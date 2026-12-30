import {readFights,mergeFights} from './gear.mjs'
import {indexLog,readPull} from './replay-log.mjs'
import {quality} from './model.mjs'
import {auctionPlan,applySettlement} from './auction.mjs'
import {settlementPanel} from './auction-ui.mjs'

// Parse only loot metadata. The watcher persists no raw chat lines.
export function chatLootEvent(line){
 if(line.length>8192)return
 const m=line.match(/^\uFEFF?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s+(\d{1,2}:\d\d:\d\d)(?:\.(\d+))?(?:[+-]\d+(?::?\d\d)?)?\s+(.+)$/)
 if(!m)return
 const msg=m[6]
 const itemId=Number(msg.match(/\|Hitem:(\d{1,7})(?=:|\|)/i)?.[1])||undefined
 const plain=msg.replace(/\|c[0-9a-f]{8}|\|r|\|H(?:item|player|channel):[^|]+\|h|\|h/gi,'')
 const list=plain.match(/^\s*\[团队领袖\].*?[：:]\s*(\d{1,4})[:：]\s*(.+?)\s*[(（](\d{1,4})[)）]\s*$/)
 const pick=plain.match(/^([^|[\]：:]{1,64}?)获得了?物品[：:]\s*(.+?)(?:[x×](\d+))?[。.]?$/)
 if(!list&&!pick)return
 const name=(list||pick)[2].trim().replace(/^\[|\]$/g,'').trim()
 if(!name||name.length>80||name.includes('|')||+pick?.[3]>9999)return
 const color=msg.match(/\|cff([0-9a-f]{6})\|Hitem:/i)?.[1].toLowerCase()
 const stamp={month:+m[1],day:+m[2],year:m[3]?+m[3]+(+m[3]<100?2000:0):undefined,time:m[4],ms:Number((m[5]||'').padEnd(3,'0').slice(0,3))}
 return {...stamp,name,itemId,color,...list?{slot:list[1],level:list[3],qty:1}:{qty:+pick[3]||1,who:pick[1].trim()}}
}
export function lootFromChat(text,pulls){
 return lootFromEvents(text.split(/\r?\n/).map(chatLootEvent).filter(Boolean),pulls)
}
export function lootFromEvents(events,pulls){
 const kills=pulls.filter(p=>p.result==='击杀')
 if(!kills.length)return []
 const years=new Set(kills.flatMap(p=>[new Date(p.start).getUTCFullYear(),new Date(p.start+p.duration+600000).getUTCFullYear()]))
 const drops=[],pickups=[],seen=new Set()
 for(const event of events){
  const {month,day,year,time,ms,name,slot}=event
  let p,at
  for(const y of year?[year]:[...years].reverse()){
   at=Date.UTC(y,month-1,day,...time.split(':').map(Number),ms)
   if(new Date(at).getUTCMonth()!==month-1)continue
   const found=pulls.findLast(p=>p.start<=at)
   if(found?.result==='击杀'&&at>=found.start+found.duration-1500&&at<=found.start+found.duration+600000){
    p=found;break
   }
  }
  if(!p)continue
  const near=at-p.start-p.duration<=45000
  const row={...event,at,pull:p,near}
  if(slot){
   const key=[p.start,near?'boss':Math.floor(at/30000),slot,name].join('/')
   if(seen.has(key))continue
   seen.add(key)
   drops.push(row)
  }else pickups.push(row)
 }
 for(const d of drops){
  const pick=pickups.find(e=>!e.used&&e.pull===d.pull&&e.name===d.name&&(!e.itemId||!d.itemId||e.itemId===d.itemId))
  if(pick){
   pick.used=true;d.who=pick.who;d.itemId||=pick.itemId;d.color||=pick.color
   d.near||=pick.near
  }
 }
 for(const p of pickups){
  if(p.used||!p.near||/^(?:秘典|配方|图样|设计图|公式|技能书)[：:]/.test(p.name))continue
  drops.push(p)
 }
 const counts=new Map()
 return drops.sort((a,b)=>a.at-b.at).map(d=>{
  const key='chat/'+d.pull.start+'/'+d.name
  counts.set(key,(counts.get(key)||0)+1)
  const boss=d.near?d.pull.boss:''
  const note=[d.slot?'团长清单 #'+d.slot+' · 装等 '+d.level:'拾取消息，需核对',d.who?'拾取人 '+d.who:'',!boss?'非击杀时段，来源待核对':''].filter(Boolean).join(' · ')
  const qualityName=({ffffff:'普通','1eff00':'优秀','0070dd':'精良',a335ee:'史诗',ff8000:'传说'})[d.color]||'史诗'
  return {kind:'loot',sourceKey:key+'/'+counts.get(key),name:d.name,itemId:d.itemId,boss,time:d.time,note,qty:d.qty,quality:qualityName,status:'待分配',person:'',file:'',at:0,listed:!!d.slot}
 })
}

export function mergeRaid(r,gear,pulls,loot,uid,aliases=new Map()){
 if(gear){
  const names=new Map(gear.players.map(p=>[p.guid,aliases.get(p.name)||p.name||p.alias]))
  mergeFights(r,gear.fights,names,uid,true)
 }
 const byTime=new Map((r.pulls||[]).map(p=>[p.start,p]))
 for(const p of pulls){
  const players=p.players.map(u=>({...u,person:aliases.get(u.person)||u.person}))
  byTime.set(p.start,{...p,players})
  for(const {person} of players)if(!r.members.includes(person))r.members.push(person)
 }
 r.pulls=[...byTime.values()].sort((a,b)=>a.start-b.start)
 for(const {listed,...row} of loot){
  if(!r.rows.some(e=>e.sourceKey===row.sourceKey))r.rows.push({...row,id:uid()})
 }
}

// Keep one copy of each event and point. Replace GUIDs with per-pull identifiers.
export function pack(data){
 const ids=new Map()
 function id(value){
  if(!value)return value
  if(!ids.has(value))ids.set(value,'u'+ids.size)
  return ids.get(value)
 }
 const unit=({positions,casts,deaths,...u})=>({...u,id:id(u.id)})
 const packed={players:data.players.map(unit),enemies:data.enemies.map(unit),focus:data.focus.map(id),
  events:data.events.map(e=>({...e,id:id(e.id),target:id(e.target)})),
  deaths:data.deaths.map(d=>({...d,id:id(d.id),recent:d.recent.map(e=>({...e,sourceId:id(e.sourceId),...(e.petOwnerId?{petOwnerId:id(e.petOwnerId)}:{})}))})),
  includesAbsorbs:data.includesAbsorbs,includesPets:data.includesPets}
 if(data.analysis){
  const {names,taken,auras,controls}=data.analysis
  const event=([t,src,dst,...rest])=>[t,id(src),id(dst),...rest]
  for(const u of packed.players)u.output=u.output.map(e=>[...e.slice(0,7),id(e[7]),e[8]])
  packed.analysis={names:Object.fromEntries(Object.entries(names).map(([k,v])=>[id(k),v])),
   taken:taken.map(event),auras:auras.map(event),controls:controls.map(e=>e.length>8?[...event(e.slice(0,8)),id(e[8])]:event(e))}
 }
 return packed
}
// Manual imports and the local folder watcher publish identical raid records.
export function pullRecord(p,parsed,key){
 const players=parsed.players.map(u=>({person:u.name,actual:Math.round(u.damage*100000/p.duration)/100}))
 const {offset,end,...info}=p
 return {...info,key,players,includesPets:parsed.includesPets}
}
export function unpack(data,pull,raid){
 if(pull&&raid){
  // The DPS array preserves the archive's player order, including any roster aliases.
  data.players.forEach((u,i)=>{u.name=pull.players[i]?.person||u.name})
  const fight=raid.fights?.find(f=>f.boss===pull.boss&&f.stamp.split('.')[0]===pull.stamp)
  for(const {person} of fight?.people||[]){
   if(!data.players.some(p=>p.name===person))data.players.push({id:'roster'+data.players.length,name:person,player:true,points:[],max:0})
  }
  for(const u of data.players){
   const short=u.name.split('-')[0]
   u.label=data.players.some(p=>p!==u&&p.name.split('-')[0]===short)?u.name:short
  }
 }
 const units=new Map()
 for(const u of [...data.players,...data.enemies]){
  u.positions=u.points.filter(p=>p.x!=null);u.casts=[];u.deaths=[];units.set(u.id,u)
 }
 for(const e of data.events)units.get(e.id)?.casts.push(e)
 for(const d of data.deaths)units.get(d.id)?.deaths.push(d)
 return data
}

if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope){
 let file,pulls,gear
 self.onmessage=async({data})=>{
  try{
   if(data.file){
    file=data.file
    gear=await readFights(file)
    ;({pulls}=await indexLog(file))
    if(!pulls.length)throw Error('没有找到有效的首领战斗，请检查日志。')
    postMessage({gear,pulls})
   }else{
    const records=[]
    for(const p of pulls){
     postMessage({progress:'正在关联战斗 '+(records.length+1)+' / '+pulls.length+' · '+p.boss})
     const parsed=await readPull(file,p,gear.players)
     const res=await fetch('/api/replay',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(pack(parsed))})
     const {key,error}=await res.json()
     if(!res.ok)throw Error(error||'无法保存复盘')
     records.push(pullRecord(p,parsed,key))
    }
    postMessage({records})
   }
  }catch(e){postMessage({error:e.message})}
 }
}


export function importRaid({$,esc,raid,book,modal,commit,choose,uid,toast,items}){
 let worker,gear,pulls=[],chat='',rows=[],records,readSettlement
 const dlg=$('dialog')
 modal('联合导入日志',`<p>同时选择 WoWCombatLog 和 WoWChatLog。已有战斗可只选聊天日志，补录掉落、拍卖和工资。原始日志仅在本机解析。</p>
 <input id="raidFiles" type="file" multiple accept=".txt,.log">
 <p id="raidStatus" role="status"></p>
 <div id="raidPreview" hidden>
 <label>关联活动<select name="target" id="raidTarget"><option value="">新建活动</option>${book.raids.map(r=>`<option value="${r.id}">${r.date} · ${esc(r.name)}</option>`).join('')}</select></label>
 <div id="raidNew" class="fields"><label>活动名称<input name="title" maxlength="80"></label><label>活动日期<input name="day" type="date"></label></div>
 <details id="raidNames"><summary>核对团员名称</summary><div class="fields"></div></details>
 <div id="raidDrops"></div><div id="raidSettlement"></div></div>`,async d=>{
  if(button.disabled)return
  if(!d.target&&(!d.title||!d.day))throw Error('请填写活动名称和日期')
  const target=d.target||uid()
  const aliases=new Map()
  if(gear){
   const named=gear.players.map((p,i)=>{
    const person=d['alias'+i]||p.name||p.alias
    if(p.name)aliases.set(p.name,person)
    else p.alias=person
    return person
   })
   if(new Set(named).size!==named.length)throw Error('角色名重复，请核对团员名称')
  }
  const loot=Array.from($('#raidDrops').querySelectorAll('input:checked'),el=>rows[+el.value])
  const settlement=readSettlement()
  if(!gear&&!loot.length&&!settlement.cases.length)throw Error('请选择需要添加的掉落或流水')
  const save=async()=>{
   const ok=await commit(b=>{
    let r=b.raids.find(q=>q.id===target)
    if(!r){
     r={id:target,name:d.title,date:d.day,members:[],rows:[]}
     b.raids.unshift(r);b.raids.sort((a,b)=>b.date.localeCompare(a.date))
    }
    mergeRaid(r,gear,records||[],loot,uid,aliases)
    applySettlement(r,settlement.cases,settlement.decisions,uid,aliases)
   },true,()=>choose(target))
   if(ok)toast('新增 '+loot.length+' 条掉落 · '+(settlement.cases.length-settlement.decisions.size)+' 项待确认')
   else unlock()
  }
  button.disabled=input.disabled=sel.disabled=true
  $('#raidPreview').inert=true
  status.scrollIntoView({block:'center'})
  if(!gear||records)return save()
  worker.onmessage=({data})=>{
   if(data.progress)status.textContent=data.progress
   else if(data.error)fail(data.error)
   else{records=data.records;save()}
  }
  worker.postMessage({save:true})
 },'确认导入')
 const input=$('#raidFiles'),sel=$('#raidTarget'),status=$('#raidStatus'),button=dlg.querySelector('[type=submit]')
 const unlock=()=>{button.disabled=input.disabled=sel.disabled=false;$('#raidPreview').inert=false}
 const fail=msg=>{unlock();if(!gear)button.disabled=true;toast(msg)}
 button.disabled=true
 dlg.addEventListener('close',()=>worker?.terminate(),{once:true})
 function preview(){
  const r=book.raids.find(r=>r.id===sel.value)
  $('#raidNew').hidden=!!r
  $('#raidNames').hidden=!gear?.players.length
  $('#raidNames .fields').innerHTML=(gear?.players||[]).map((p,i)=>{
   const short=p.name.split('-')[0]
   const match=r?.members.includes(short)&&!r.members.includes(p.name)&&gear.players.filter(q=>q.name.split('-')[0]===short).length===1
   return `<label>${esc(p.name||p.alias)}<input name="alias${i}" value="${esc(match?short:p.name||p.alias)}" maxlength="80"></label>`
  }).join('')
  const battles=gear?pulls:r?.pulls||[]
  const drops=lootFromChat(chat,battles)
  const existing=new Set(r?.rows.map(e=>e.sourceKey))
  rows=drops.filter(row=>!existing.has(row.sourceKey))
  const roster=gear?.players.length?gear.players.map(p=>p.name||p.alias):gear?.participants||[]
  const members=[...new Set([...(r?.members||[]),...roster])]
  const plans=auctionPlan(chat,battles,drops,members,r)
  for(const row of rows){
   row.itemId||=items.resolve(row.name)||undefined
   row.quality=quality[items.known.get(row.itemId)?.quality-1]||row.quality
  }
  status.textContent=battles.length+' 场战斗 · '+battles.filter(p=>p.result==='击杀').length+' 次击杀'+(gear?' · '+gear.players.length+' 人有装备快照':'')
  const list=$('#raidDrops')
  list.innerHTML=!rows.length?`<p>${!battles.length?'请关联已有战斗的活动或同时选择战斗日志。':!chat?'战斗日志没有拾取明细。可稍后补选 WoWChatLog。':drops.length?'已跳过已有掉落，可核对新增拍卖。':'未匹配到击杀后的掉落，请核对两份日志的日期和时段。'}</p>`:
   `<details ${plans.length?'':'open'}><summary>团长清单 ${rows.filter(d=>d.listed).length} 件 · 其他拾取 ${rows.filter(d=>!d.listed).length} 条 · 已选 <b></b> 件</summary><p>按击杀时间匹配首领。默认只勾选团长清单，取消勾选会同时排除对应拍卖。</p>`+
   rows.map((d,i)=>`<label class="dropCheck"><input type="checkbox" value="${i}" ${d.listed?'checked':''}><span>${esc(d.name)}${d.qty>1?' ×'+d.qty:''}<small>${d.time} · ${esc(d.boss||'来源待核对')} · ${esc(d.note)}</small></span></label>`).join('')+'</details>'
  const boxes=new Map(Array.from(list.querySelectorAll('input'),el=>[rows[+el.value].sourceKey,el]))
  readSettlement=settlementPanel($('#raidSettlement'),plans,members,esc,key=>existing.has(key)||boxes.get(key)?.checked)
  list.onchange=()=>{
   if(rows.length)list.querySelector('summary b').textContent=list.querySelectorAll('input:checked').length
   readSettlement.refresh?.()
  }
  list.onchange()
  $('#raidPreview').hidden=false
  button.disabled=!gear&&!rows.length&&!plans.length
 }
 sel.onchange=preview
 input.onchange=async()=>{
  if(input.disabled)return
  worker?.terminate();records=gear=null;pulls=[];chat=''
  $('#error').hidden=$('#raidPreview').hidden=button.disabled=true
  status.textContent='正在读取本地日志…'
  input.disabled=true
  try{
   const files=Array.from(input.files)
   if(!files.length||files.length>2)throw Error('请选择一份战斗日志和可选的一份聊天日志')
   let file
   for(const f of files){
    if(/COMBAT_LOG_VERSION|ENCOUNTER_START,|ZONE_CHANGE,|(?:SPELL|SWING)_\w+,/.test(await f.slice(0,65536).text())||/combatlog/i.test(f.name)){
     if(file)throw Error('一次只能选择一份战斗日志')
     file=f
    }else{
     if(chat||f.size>64*1024*1024)throw Error('请选择一份 64 MB 以内的聊天日志')
     chat=await f.text()
    }
   }
   if(!dlg.open||!input.isConnected)return
   sel.value=raid().id
   if(!file)return preview()
   worker=new Worker(new URL('./raid-log.mjs',import.meta.url),{type:'module'})
   worker.onerror=()=>fail('解析失败，请检查日志文件')
   worker.onmessage=({data})=>{
    if(data.error){status.textContent=data.error;return}
    gear=data.gear;pulls=data.pulls
    const first=pulls[0],date=new Date(first.start).toISOString().slice(0,10)
    const same=book.raids.find(r=>r.pulls?.some(p=>p.start===first.start)||r.fights?.some(f=>f.stamp===gear.fights[0]?.stamp&&f.boss===first.boss))
    sel.value=same?.id||book.raids.find(r=>r.date===date&&r.name===gear.raidName)?.id||(raid().date===date&&book.raids.includes(raid())&&!raid().pulls?.length?raid().id:'')
    dlg.querySelector('[name=title]').value=gear.raidName||first.boss
    dlg.querySelector('[name=day]').value=date
    preview()
   }
   worker.postMessage({file})
  }catch(e){status.textContent=e.message}finally{input.disabled=false}
 }
}
