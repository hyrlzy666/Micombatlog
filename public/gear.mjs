import {readProfile,differences} from './talent.mjs'
export const slots=['头部','颈部','肩部','衬衣','胸部','腰部','腿部','脚部','手腕','手部','戒指 1','戒指 2','饰品 1','饰品 2','背部','主手','副手','远程','战袍']
export function parseGear(line){
 // Look for entire equipment arrays, not the preceding talent/trait arrays.
 for(const group of line.matchAll(/\[\s*(\(\s*\d+,\s*\d+,\s*\([^[]*?)\s*\]/g)){
  const tuples=group[1].split(/\)\s*,\s*\(\s*(?=\d+,\s*\d+,\s*\()/)
  if(tuples.length<17||tuples.length>19)continue
  const values=tuples.map(s=>s.match(/^\(?\s*(\d{1,7}),\s*(\d{1,5}),\s*\(/)).map(m=>m&&[Number(m[1]),Number(m[2])])
  if(values.every(Boolean)&&values.some(([id])=>id))return values
 }
 return null
}
export async function readFights(file){
 const reader=file.stream().pipeThrough(new TextDecoderStream()).getReader()
 let forever=true,zone='',zoneId,raidName,current,tail='',invalid=0,lines=0
 const fights=[],names=new Map(),players=new Set(),participants=new Set()
 function line(s){
  if(s.includes('COMBAT_LOG_VERSION,'))forever=/COMBAT_LOG_VERSION,22,.*PROJECT_ID,18\b/.test(s)
  if(!raidName&&s.includes('ZONE_CHANGE,')){
   const m=s.match(/ZONE_CHANGE,(\d+),"([^"]+)"/)
   if(m&&m[1]!==zoneId){zoneId=m[1];zone=m[2]}
  }
  if(s.includes('ENCOUNTER_START,')){
   raidName||=zone
   const m=s.match(/(.*?)\bENCOUNTER_START,(\d+),"([^"]+)"/)
   current=null
   if(!m)return
   const stamp=m[1].trim().slice(-70)||'第 '+(++lines)+' 场'
   current={stamp,boss:m[3],enc:m[2],result:'未知',people:[]}
   fights.push(current)
  }else if(s.includes('ENCOUNTER_END,')){
   const m=s.match(/ENCOUNTER_END,(\d+),"[^"]*",\d+,\d+,([01])(?:,|$)/)
   if(m&&current?.enc===m[1])current.result=m[2]==='1'?'击杀':'未击杀'
   current=null
  }else if(current&&s.includes('COMBATANT_INFO,')){
   const guid=s.match(/COMBATANT_INFO,(Player-[\w-]+),/)?.[1],gear=parseGear(s)
   if(!guid||!gear){invalid++;return}
   if(!current.people.some(p=>p.guid===guid)){
    const profile=forever?readProfile(s):null
    current.people.push({guid,gear,...profile?{profile}:{}});players.add(guid)
   }
  }
  if(s.includes('Player-'))for(const m of s.matchAll(/(Player-[\w-]+),"([^"]{1,80})"/g)){
   names.set(m[1],m[2])
   if(current&&m[2]!=='nil')participants.add(m[2])
  }
 }
 try{
  while(true){
   const {done,value}=await reader.read()
   const batch=(tail+(value||'')).split(/\r?\n/)
   tail=done?'':batch.pop().slice(-64000)
   for(const s of batch)line(s)
   if(done)break
  }
 }finally{await reader.cancel()}
 return {raidName,all:fights.length,invalid,participants:[...participants],fights:fights.filter(f=>f.people.length),players:[...players].map((guid,i)=>({guid,alias:'P'+(i+1),name:names.get(guid)||''}))}
}
export function mergeFights(r,selected,names,uid,allowExisting=false){
 r.fights??=[]
 let count=0
 for(const f of selected){
  const people=f.people.filter(p=>names.get(p.guid)).map(p=>({person:names.get(p.guid),gear:p.gear,...p.profile?{profile:p.profile}:{}}))
  if(!people.length)continue
  let dst=r.fights.find(g=>g.stamp===f.stamp&&g.boss===f.boss)
  if(!dst){
    dst={id:uid(),boss:f.boss,result:f.result,stamp:f.stamp,people:[]}
    r.fights.push(dst)
  }
  if(dst.result==='未知'&&f.result!=='未知')dst.result=f.result
  for(const p of people){
   const old=dst.people.find(x=>x.person===p.person)
   if(old){
    if(JSON.stringify(old.gear)!==JSON.stringify(p.gear))throw Error('同一场战斗已有不同快照，请先核对 '+p.person)
    if(p.profile&&!old.profile){old.profile=p.profile;count++}
    else if(p.profile?.hands&&old.profile&&!old.profile.hands){old.profile.hands=p.profile.hands;count++}
    continue
   }
   dst.people.push(p);count++
   if(!r.members.includes(p.person))r.members.push(p.person)
  }
 }
 if(!count&&!allowExisting)throw Error('没有新增快照，请检查勾选项、角色名或重复导入')
 return count
}
function when(r,f){
 const m=f.stamp.match(/(?:(\d+)\/(\d+)(?:\/(\d+))?\s+)?(\d+):(\d+):(\d+)(?:\.(\d+))?/)
 if(!m)return 0
 let [year,month,day]=r.date.split('-').map(Number)
 if(m[1]){month=+m[1];day=+m[2]}
 if(m[3])year=+m[3]+(+m[3]<100?2000:0)
 return Date.UTC(year,month-1,day,+m[4],+m[5],+m[6],Number((m[7]||'0').padEnd(3,'0').slice(0,3)))
}
export function reports(raids){
 const result=new Map(),fights=[]
 function get(name){
  if(!result.has(name))result.set(name,{name,in:0,out:0,loot:0,history:[],snapshots:[],changes:0,raids:new Set()})
  return result.get(name)
 }
 for(const r of raids){
  for(const name of r.members)get(name).raids.add(r.id)
  for(const e of r.rows){
   if(!e.person)continue
   const loot=e.kind==='loot'
   if(loot?e.status!=='已分配':!['both','personal'].includes(e.scope))continue
   const p=get(e.person)
   p.raids.add(r.id)
   const kind=loot?'loot':e.scope==='both'?(e.kind==='in'?'out':'in'):e.kind
   p[kind]+=loot?e.qty:e.amount
   p.history.push({...e,kind,rid:r.id,raid:r.name,date:r.date})
  }
  for(const f of r.fights||[])fights.push({...f,rid:r.id,raid:r.name,when:when(r,f)})
 }
 for(const f of fights.sort((a,b)=>a.when-b.when)){
  for(const {person,gear,profile} of f.people){
   const p=get(person),prev=p.snapshots.at(-1)
   p.raids.add(f.rid)
   const changes=[]
   if(prev)gear.forEach(([id],i)=>{
    const old=prev.gear[i]?.[0]
    if(old!==undefined&&id!==old)changes.push({i,old,id})
   })
   const previous=prev?.rid===f.rid?prev.profile:null
   p.snapshots.push({...f,gear,changes,profile,previous,delta:differences(profile,previous)})
   p.changes+=changes.length
  }
 }
 return [...result.values()]
}

