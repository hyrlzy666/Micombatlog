import {readdir,realpath,stat,open} from 'node:fs/promises'
import {existsSync,readdirSync,readFileSync} from 'node:fs'
import {isAbsolute,join,normalize} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {Worker,isMainThread,workerData,parentPort} from 'node:worker_threads'
import {indexLog,readPull,ownerLookback} from './public/replay-log.mjs'
import {readFights} from './public/gear.mjs'
import {mergeRaid,pack,pullRecord,chatLootEvent,lootFromEvents} from './public/raid-log.mjs'
import {validate,quality} from './public/model.mjs'
import {hyjalNames} from './public/items.mjs'

const logName=/^WoWCombatLog(?:[-_][\w() .-]+)?\.(?:txt|log)$/i
const chatName=/^WoWChatLog(?:[-_][\w() .-]+)?\.(?:txt|log)$/i
const M=1024*1024
const identity=s=>[s.dev,s.ino,s.birthtimeMs].join('/')
const waitMessage='等待新战斗'
const knownInstances={3052:'深穴',2981:'海加尔峰'}
function suggest(){
 if(process.platform!=='win32')return ''
 for(const drive of ['D','C','E','F'])for(const folder of ['battle','Program Files (x86)','Program Files','Games','Game','']){
  const path=join(drive+':\\',folder,'World of Warcraft','_forever_','Logs')
  if(existsSync(path))return path
 }
 return ''
}
async function filesIn(dir){
 const files=[]
 for(const f of await readdir(dir,{withFileTypes:true})){
  if(!f.isFile()||!(logName.test(f.name)||chatName.test(f.name)))continue
  const path=join(dir,f.name)
  const s=await stat(path).catch(e=>{if(e.code!=='ENOENT')throw e})
  if(s?.isFile())files.push({name:f.name,path,size:s.size,mtime:s.mtimeMs,id:identity(s)})
 }
 return files.sort((a,b)=>a.mtime-b.mtime)
}
async function bytesAt(file,start,size){
 const buf=Buffer.alloc(size)
 let n=0
 while(n<size){
  const {bytesRead}=await file.read(buf,n,size-n,start+n)
  if(!bytesRead)throw Error('日志正在切换，稍后重试')
  n+=bytesRead
 }
 return buf
}
async function marker(file,pos){
 const n=Math.min(48,pos)
 return createHash('sha256').update(await bytesAt(file,pos-n,n)).digest('hex')
}

// The server only scans record boundaries. It keeps byte offsets, never live
// player events. A short read or partial UTF-8 line is retried from its start.
async function scan(info,previous){
 const file=await open(info.path,'r')
 try{
  const s=await file.stat()
  if(identity(s)!==info.id||s.size<info.size)throw Error('日志发生变化，稍后重试')
  const same=previous?.id===info.id&&info.size>=previous.size
  let state=same?{...previous}:{id:info.id,size:0,pos:0,skip:0}
  if(state.mark&&await marker(file,state.pos)!==state.mark)state={id:info.id,size:0,pos:0,skip:0}
  const complete=[]
  const limit=Math.min(info.size,state.pos+16*M)
  let pending=Buffer.alloc(0),at=state.pos
  while(at<limit){
   const chunk=await bytesAt(file,at,Math.min(M,limit-at))
   let block=pending.length?Buffer.concat([pending,chunk]):chunk
   const base=at-pending.length
   at+=chunk.length
   // Some clients close a log without a final newline. Wait one unchanged
   // poll before accepting a syntactically complete final encounter end.
   if(at===info.size&&block.at(-1)!==10){
    const line=block.toString('utf8',block.lastIndexOf(10)+1).trimEnd()
    const final=/\sENCOUNTER_END,\d+,"[^"]*",\d+,\d+,[01](?:,\d+)?$/.test(line)
    if(final&&state.pendingEnd===at)block=Buffer.concat([block,Buffer.from('\n')])
    state.pendingEnd=final&&block.at(-1)!==10?at:0
   }else state.pendingEnd=0
   let i=0
   while(i<block.length){
    const lf=block.indexOf(10,i)
    if(lf<0)break
    const pos=base+i,end=Math.min(info.size,base+lf+1)
    const head=block.toString('utf8',i,Math.min(lf,i+512)).trimEnd()
    i=lf+1
    const m=head.match(/^\S+\s+\d+:\d+:\d+\S*\s+(ZONE_CHANGE|ENCOUNTER_START|ENCOUNTER_END|COMBAT_LOG_VERSION),(\d+),(.*)$/)
    if(!m)continue
    const [,kind,id,rest]=m
    if(kind==='ZONE_CHANGE'){
     const zone=rest.match(/^"([^"]+)",(\d+)/)
     if(zone&&(!state.zone||state.zone.id!==id||(!state.zone.difficulty&&+zone[2]))){
      state.zone={id,name:zone[1].slice(0,80),difficulty:+zone[2]}
     }
    }else if(kind==='COMBAT_LOG_VERSION'){
     state.active=null;state.zone=null;state.version=head
    }else if(kind==='ENCOUNTER_START'){
     const instance=rest.match(/^"[^"]*",\d+,\d+,(\d+)/)?.[1]
     const zone=knownInstances[instance]||(!instance||state.zone?.id===instance?state.zone?.name:'')
     state.active={id,pos,zone:zone||'',version:state.version}
    }else if(state.active?.id===id&&/^"[^"]*",\d+,\d+,[01](?:,|$)/.test(rest)){
     if(end>state.skip)complete.push({...state.active,end})
     state.active=null
    }
   }
   pending=block.subarray(i)
   if(pending.length>M)throw Error('战斗日志单行过长，请检查文件格式')
  }
  state.pos=at-pending.length
  state.size=at
  state.mark=await marker(file,state.pos)
  return {state,complete}
 }finally{await file.close()}
}

// Parse a completed encounter off the server thread. Reuse the same byte
// boundaries, snapshots, combat statistics and serialization as manual import.
async function parseFinished({info,part}){
 const length=part.end-part.pos
 if(length>128*M)throw Error('单场战斗日志超过 128 MB')
 const file=await open(info.path,'r')
 let bytes,before
 try{
  if(identity(await file.stat())!==info.id)throw Error('日志已轮换，请重试')
  const size=Math.min(part.pos,ownerLookback)
  before=new Blob([await bytesAt(file,part.pos-size,size)])
  bytes=await bytesAt(file,part.pos,length)
 }finally{await file.close()}
 const blob=new Blob([part.version?part.version+'\n':'',bytes])
 const {pulls}=await indexLog(blob)
 const p=pulls.find(p=>p.id===part.id&&p.result!=='未结束')
 if(!p)return null
 const gear=await readFights(blob)
 // A character with no events can still have COMBATANT_INFO. Resolve its name
 // from earlier records in the same file rather than merging unrelated P1s.
 if(gear.players.some(u=>!u.name)&&part.pos){
  const missing=new Map(gear.players.filter(u=>!u.name).map(u=>[u.guid,u]))
  const f=await open(info.path,'r')
  try{
   let end=part.pos,tail=''
   while(missing.size&&end>0){
    const start=Math.max(0,end-M)
    const text=(await bytesAt(f,start,end-start)).toString('utf8')+tail
    for(const match of text.matchAll(/(Player-[\w-]+),"([^"]{1,80})"/g)){
     const u=missing.get(match[1])
     if(u){u.name=match[2];missing.delete(u.guid)}
    }
    tail=text.slice(0,512);end=start
   }
  }finally{await f.close()}
 }
 const parsed=await readPull(blob,p,gear.players,before)
 const bytesOut=Buffer.from(JSON.stringify(pack(parsed)))
 if(bytesOut.length>64*M)throw Error('单场复盘超过 64 MB')
 const key=createHash('sha256').update(bytesOut).digest('hex')
 return {gear,record:pullRecord(p,parsed,key),data:gzipSync(bytesOut,{level:2})}
}
if(!isMainThread&&workerData?.combatWatch){
 parseFinished(workerData).then(result=>parentPort.postMessage({result}),err=>parentPort.postMessage({error:err.message}))
}
function parseAsync(info,part){
 return new Promise((resolve,reject)=>{
  const w=new Worker(new URL(import.meta.url),{workerData:{combatWatch:true,info,part},execArgv:[]})
  w.once('message',m=>m.error?reject(Error(m.error)):resolve(m.result))
  w.once('error',reject)
  w.once('exit',code=>reject(Error('战斗解析进程已退出 '+code)))
 })
}

function associate(book,target,zone,{record,gear}){
 const day=new Date(record.start).toISOString().slice(0,10)
 const title=zone||'团队副本'
 const same=p=>p.start===record.start&&p.id===record.id
 let raid
 if(target){
  raid=book.raids.find(r=>r.id===target)
  if(!raid)throw Error('指定活动已删除，请重新选择关联活动')
 }else{
  raid=book.raids.find(r=>r.pulls?.some(same))||
   book.raids.find(r=>r.date===day&&r.name===title)
 }
 if(raid?.pulls?.some(p=>same(p)&&p.result!=='未结束'))return
 if(!raid){
  raid={id:randomUUID(),date:day,name:title,members:[],rows:[]}
  book.raids.unshift(raid)
  book.raids.sort((a,b)=>b.date.localeCompare(a.date))
 }
 if(raid.pulls?.some(p=>p.start===record.start&&!same(p)))throw Error('同一时间已有其他首领，请核对关联活动')
 const aliases=new Map()
 const names=new Set([...gear.players.map(u=>u.name),...record.players.map(u=>u.person)].filter(Boolean))
 for(const full of names){
  const short=full.split('-')[0]
  if(!raid.members.includes(full)&&raid.members.includes(short)&&[...names].filter(n=>n.split('-')[0]===short).length===1)aliases.set(full,short)
 }
 mergeRaid(raid,gear,[record],[],randomUUID,aliases)
 raid.fights?.sort((a,b)=>Date.parse(a.stamp)-Date.parse(b.stamp))
 return raid
}

// Tail complete UTF-8 lines in the same folder, independent of combat file
// rotation. Never persist the tail or ordinary conversation.
async function readChat(info,previous){
 const file=await open(info.path,'r')
 try{
  const s=await file.stat()
  if(identity(s)!==info.id||s.size<info.size)throw Error('聊天日志发生变化，将重试')
  let pos=previous?.id===info.id&&info.size>=previous.size?previous.pos:0
  if(pos&&previous.mark&&await marker(file,pos)!==previous.mark)pos=0
  const size=Math.min(info.size,pos+4*M)
  const buf=await bytesAt(file,pos,size-pos)
  let end=buf.lastIndexOf(10)+1
  if(!end&&buf.length>=4*M)throw Error('聊天日志单行过长，请检查文件格式')
  // A final complete message may be flushed without a newline on logout.
  let pendingEnd=0
  if(end<buf.length&&size===info.size){
   if(previous?.pendingEnd===size&&/[。.)）]\s*$/.test(buf.toString('utf8',end)))end=buf.length
   else if(previous?.pendingEnd!==size)pendingEnd=size
  }
  const events=[]
  for(const line of buf.toString('utf8',0,end).split(/\r?\n/)){
   if(!/团队领袖|获得了?物品/.test(line))continue
   const event=chatLootEvent(line)
   if(event)events.push(event)
  }
  pos+=end
  return {events,state:{pos,size,id:info.id,mtime:info.mtime,pendingEnd,mark:await marker(file,pos)}}
 }finally{await file.close()}
}

let equipment
function equipmentIndex(){
 if(equipment)return equipment
 const gear=JSON.parse(readFileSync(new URL('./tools/forever/gear.json',import.meta.url),'utf8'))
 const names=new Map(),qualities=new Map()
 function index(name,id){
  if(name)names.set(name,names.has(name)&&names.get(name)!==id?0:id)
 }
 for(const [id,entry] of Object.entries(gear))index(entry[5],+id)
 const dir=new URL('./wowhead-cache/',import.meta.url)
 if(existsSync(dir))for(const file of readdirSync(dir)){
  if(!/^\d+\.json$/.test(file))continue
  try{
   const {id,name,title,quality:q}=JSON.parse(readFileSync(new URL(file,dir),'utf8'))
   if(gear[id]){index(name,id);index(title,id)}
   if(quality[q-1])qualities.set(id,quality[q-1])
  }catch{} // A missing or incomplete cache entry must not block local import.
 }
 for(const [id,name] of Object.entries(hyjalNames))names.set(name,+id)
 return equipment={gear,names,qualities}
}
const gearSuffix=/(?:头盔|面甲|头饰|头冠|兜帽|护目镜|项链|项圈|护符|坠饰|肩铠|肩甲|护肩|披风|斗篷|披肩|胸甲|长袍|外套|战甲|胸铠|护腕|腕甲|护臂|手套|护手|腰带|腰索|束带|护腿|腿甲|护胫|长裤|战靴|长靴|便鞋|裹足|鞋子|指环|戒指|之戒|徽记|神像|圣契|图腾|魔杖|法杖|权杖|巨锤|战锤|钉锤|匕首|长剑|巨剑|短剑|战斧|巨斧|长弓|弩弓|盾牌|壁垒)$/
function identifyWithSource(row,listed){
 if(/^(?:秘典|配方|图样|设计图|公式|技能书|结构图|图纸|书卷|手册)[：:]/.test(row.name))return false
 const {gear,names,qualities}=equipmentIndex()
 row.itemId||=names.get(row.name)||undefined
 if(row.itemId)row.quality=qualities.get(row.itemId)||row.quality
 // A raid leader's numbered item-level list is explicit evidence. Do not
 // turn every pickup (herbs, cloth, currency, etc.) into an equipment row.
 return listed||row.qty===1&&(!!gear[row.itemId]||gearSuffix.test(row.name))
}
function startChat(files){
 return {count:0,events:[],sent:{},files:Object.fromEntries(files.map(f=>[f.name,{id:f.id,pos:f.size,size:f.size,mtime:f.mtime}]))}
}
function rememberChat(chat,incoming){
 const now=Date.now()
 const events=chat.events.filter(e=>e.seenAt>now-86400000)
 const known=new Set(events.map(e=>e.hash))
 for(const event of incoming){
  const hash=createHash('sha256').update(JSON.stringify(event)).digest('hex')
  if(known.has(hash))continue
  events.push({...event,hash,seenAt:now});known.add(hash)
 }
 return events.slice(-2000)
}
function mergeChat(book,config,chat){
 const byStart=new Map(),owners=new Map()
 const raids=config.target?book.raids.filter(r=>r.id===config.target):book.raids
 for(const raid of raids)for(const p of raid.pulls||[]){
  if(byStart.has(p.start)&&raid.id!==config.last?.raid)continue
  byStart.set(p.start,p);owners.set(p.start,raid)
 }
 const pulls=[...byStart.values()].sort((a,b)=>a.start-b.start)
 const candidates=lootFromEvents(chat.events,pulls)
 let updated=false,latest
 const sent={...chat.sent}
 for(const {listed,...row} of candidates){
  const start=+row.sourceKey.split('/')[1]
  const raid=owners.get(start)
  if(!raid||!identifyWithSource(row,listed))continue
  // Do not attach a late, unanchored list to the previous boss while a
  // second encounter may still be waiting for its end record.
  if(!row.boss&&!pulls.some(p=>p.start>start))continue
  const key=raid.id+'/'+row.sourceKey
  const prior=sent[key]
  const existing=raid.rows.find(r=>r.sourceKey===row.sourceKey)
  if(!existing&&!prior){
   const id=randomUUID()
   raid.rows.push({...row,id})
   sent[key]={id,note:row.note,listed}
   chat.count+=row.qty
   latest={raid:raid.id,boss:row.boss,name:row.name}
   updated=true
  }else if(existing&&prior?.id===existing.id&&existing.note===prior.note&&existing.status==='待分配'){
   // Only enrich our own untouched message. Preserve assignments, edits,
   // manual imports and deletions when the second log catches up.
   if((listed||!prior.listed)&&(existing.note!==row.note||(!existing.itemId&&row.itemId))){
    existing.note=row.note
    if(!existing.itemId&&row.itemId){existing.itemId=row.itemId;existing.quality=row.quality}
    sent[key]={id:existing.id,note:row.note,listed}
    updated=true
   }
  }else if(existing&&!prior)sent[key]={manual:true}
 }
 chat.sent=Object.fromEntries(Object.entries(sent).slice(-2000))
 return {updated,latest}
}
export function createCombatWatch(db){
 db.exec('CREATE TABLE IF NOT EXISTS combat_watch (id INTEGER PRIMARY KEY, content TEXT NOT NULL)')
 const getBook=db.prepare('SELECT content,rev FROM book WHERE id=1')
 const writeBook=db.prepare('UPDATE book SET content=?,rev=rev+1 WHERE id=1 AND rev=?')
 const writeReplay=db.prepare('INSERT OR IGNORE INTO replays VALUES(?,?,?)')
 const writeState=db.prepare('INSERT OR REPLACE INTO combat_watch VALUES(1,?)')
 let config=JSON.parse(db.prepare('SELECT content FROM combat_watch WHERE id=1').get()?.content||'null')||
  {enabled:false,dir:suggest(),target:'',files:{},count:0}
 let timer,busy=false,configuring=false,message='',error='',activeFile='',chatFile=''
 const currentRev=db.prepare('SELECT rev FROM book WHERE id=1')
 const persist=next=>{writeState.run(JSON.stringify(next));config=next}
 function status(){
  const {enabled,dir,target,last,count}=config
  const active=config.files[activeFile]?.active
  return {enabled,dir,target,last,count,file:activeFile,error,chatFile,lootCount:config.chat?.count||0,lastLoot:config.chat?.last,
   message:!enabled?'未开启':error||message||(active?'战斗进行中，等待结束':waitMessage)}
 }
 async function configure({enabled,dir,target=''}){
  if(configuring)throw Error('正在保存监听设置')
  if(typeof enabled!=='boolean')throw Error('无效的监听设置')
  if(!enabled){
   persist({...config,enabled:false});error=message=activeFile=chatFile=''
   return status()
  }
  configuring=true
  try{
   if(typeof dir!=='string'||!isAbsolute(dir)||/^[\\/]{2}/.test(dir)||dir.includes('\0'))throw Error('请填写本机日志文件夹的完整路径')
   if(typeof target!=='string'||target&&!JSON.parse(getBook.get().content).raids.some(r=>r.id===target))throw Error('请重新选择关联活动')
   dir=await realpath(normalize(dir))
   if(/^[\\/]{2}/.test(dir))throw Error('请选择本机文件夹')
   const all=await filesIn(dir)
   const listed=all.filter(f=>logName.test(f.name)),chats=all.filter(f=>chatName.test(f.name))
   const keep=config.enabled&&config.dir===dir
   const files=keep?config.files:Object.fromEntries(listed.map(f=>[f.name,{id:f.id,size:f.size,pos:0,skip:f.size}]))
   const chat=keep&&config.target===target&&config.chat?config.chat:startChat(chats)
   persist({enabled:true,dir,target,files,chat,count:keep?config.count:0,last:keep?config.last:null})
   error=message=''
   activeFile=listed.at(-1)?.name||''
   chatFile=chats.at(-1)?.name||''
   return status()
  }catch(e){
   if(e.code)throw Error('无法读取此目录，请检查 Logs 路径和访问权限')
   throw e
  }finally{configuring=false}
 }
 function saveResult(expected,result,zone){
  if(config!==expected)return
  db.exec('BEGIN IMMEDIATE')
  try{
   const saved=getBook.get()
   const book=JSON.parse(saved.content)
   const raid=associate(book,config.target,zone,result)
   let next=config
   if(raid){
    validate(book)
    const content=JSON.stringify(book)
    if(Buffer.byteLength(content)>8*M)throw Error('账本已达到 8 MB，请整理历史记录后重试')
    const {key,boss,result:outcome,start}=result.record
    writeReplay.run(key,Date.now(),result.data)
    if(!writeBook.run(content,saved.rev).changes)throw Error('账本已更新，稍后重试')
    next={...config,count:config.count+1,last:{raid:raid.id,name:raid.name,boss,outcome,start,at:Date.now(),rev:saved.rev+1}}
    writeState.run(JSON.stringify(next))
   }
   db.exec('COMMIT')
   config=next
  }catch(e){db.exec('ROLLBACK');throw e}
 }
 function saveChat(expected,chat){
  if(config!==expected)return
  db.exec('BEGIN IMMEDIATE')
  try{
   const saved=getBook.get(),book=JSON.parse(saved.content)
   const {updated,latest}=mergeChat(book,expected,chat)
   chat.checkedRev=saved.rev
   if(updated){
    validate(book)
    const content=JSON.stringify(book)
    if(Buffer.byteLength(content)>8*M)throw Error('账本已达到 8 MB，请整理历史记录后重试')
    if(!writeBook.run(content,saved.rev).changes)throw Error('账本已更新，稍后重试')
    chat.checkedRev++
    if(latest)chat.last={...latest,rev:chat.checkedRev}
   }
   const next={...expected,chat}
   writeState.run(JSON.stringify(next))
   db.exec('COMMIT')
   config=next
  }catch(e){db.exec('ROLLBACK');throw e}
 }
 async function pollChat(expected,files,failures){
  if(!expected.chat){persist({...expected,chat:startChat(files)});return}
  const chat={...expected.chat,files:{...expected.chat.files}}
  let changed=false
  const incoming=[]
  for(const info of files){
   const prev=chat.files[info.name]
   if(prev?.id===info.id&&prev.size===info.size&&!prev.pendingEnd&&prev.mtime===info.mtime)continue
   try{
    const {state,events}=await readChat(info,prev)
    if(expected!==config)return
    chat.files[info.name]=state
    incoming.push(...events);changed=true
   }catch{failures.push(info.name+' · 聊天日志暂不可读，正在重试')}
  }
  if(expected!==config)return
  const expired=chat.events[0]?.seenAt<=Date.now()-86400000
  if(incoming.length||expired)chat.events=rememberChat(chat,incoming)
  if(chat.events.length&&(incoming.length||currentRev.get().rev!==chat.checkedRev))saveChat(expected,chat)
  else if(changed||expired)persist({...expected,chat})
 }
 async function poll(){
  if(!config.enabled||busy||configuring)return
  busy=true
  let expected=config
  const failures=[]
  try{
   const all=await filesIn(expected.dir)
   const listed=all.filter(f=>logName.test(f.name)),chats=all.filter(f=>chatName.test(f.name))
   if(config!==expected)return
   activeFile=listed.at(-1)?.name||''
   chatFile=chats.at(-1)?.name||''
   for(const info of listed){
    const prev=expected.files[info.name]
    if(prev?.id===info.id&&prev.size===info.size&&!prev.pendingEnd&&(!prev.mtime||prev.mtime===info.mtime))continue
    try{
     const {state,complete}=await scan(info,prev)
     if(config!==expected)return
     for(const part of complete){
      message='正在导入战斗…'
      const result=await parseAsync(info,part)
      if(config!==expected)return
      if(result)saveResult(expected,result,part.zone)
      expected=config
     }
     persist({...expected,files:{...expected.files,[info.name]:{...state,mtime:info.mtime}}})
     expected=config
    }catch(e){
     if(config!==expected)return
     failures.push(info.name+' · '+(e.code?'文件暂不可读，正在重试':e.message))
    }
   }
   try{
    await pollChat(expected,chats,failures)
    expected=config
   }catch(e){failures.push('掉落同步失败 · '+e.message)}
  }catch{failures.push('无法读取日志目录，将自动重试')}
  finally{
   if(expected===config){error=failures[0]||'';message=''}
   busy=false
  }
 }
 function start(){
  if(timer)return
  timer=setInterval(poll,2000)
  timer.unref()
  void poll()
 }
 return {configure,status,poll,start}
}
