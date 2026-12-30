import {enemyCasts,buildMechanics} from './replay-mechanics.mjs'
// Full-pull metrics deliberately ignore the graph selection and playback clock.
const sum=(list,fn)=>list.reduce((n,e)=>n+fn(e),0)
const distinct=deaths=>new Set(deaths.map(d=>d.id)).size
const byTime=(a,b)=>a.t-b.t
const lastHit=d=>d.recent?.findLast(e=>!e.heal&&e.t<=d.t&&e.t>=d.t-3000)
const effective=e=>Math.max(0,e.amount-(e.excess||0))
function breakdown(events){
 const map=new Map()
 for(const e of events){
  const key=(e.pet||'')+':'+(e.spellId||e.spell)
  if(!map.has(key))map.set(key,{...e,amount:0,count:0})
  const r=map.get(key)
  r.amount+=e.amount;r.count++
 }
 return [...map.values()].sort((a,b)=>b.amount-a.amount).slice(0,5)
}

// Keep only a small summary for comparisons. Unit IDs are local to each pull.
export function attempt(data,pull){
 const deaths=[...data.deaths].sort(byTime),first=deaths[0]
 const players=data.players.map(u=>{
  const damage=u.output?sum(u.output,e=>e[1]===0?e[2]:0):null
  const healing=u.output?sum(u.output,e=>e[1]===1?e[2]:0):null
  return {id:u.id,name:u.name,label:u.label||u.name,damage,healing,
   dps:damage==null?null:damage*1000/pull.duration,hps:healing==null?null:healing*1000/pull.duration,
   deaths:deaths.filter(d=>d.id===u.id).length}
 })
 const boss=data.focus.length===1&&data.enemies.find(u=>u.id===data.focus[0])
 let low=null
 if(boss)for(const p of boss.points)if(p.max>0&&p.hp>=0&&p.hp<=p.max)low=Math.min(low??1,p.hp/p.max)
 return {result:pull.result,duration:pull.duration,players,low,dead:distinct(deaths),count:deaths.length,
  first:first&&{t:first.t,name:players.find(u=>u.id===first.id)?.label,spell:lastHit(first)?.spell||first.spell}}
}

// Earliest rolling window wins ties. A resurrection cannot double-count a player.
export function deathWave(deaths){
 let best=null
 for(let i=0;i<deaths.length;i++){
  const start=deaths[i].t,group=[]
  for(let j=i;j<deaths.length&&deaths[j].t<=start+5000;j++)group.push(deaths[j])
  const size=distinct(group)
  if(size<2||size<=(best?.size||0))continue
  const hits=new Map()
  for(const d of group){
   if(!d.hit?.spell)continue
   const key=d.hit.spellId||d.hit.spell
   if(!hits.has(key))hits.set(key,{spell:d.hit.spell,players:new Set()})
   hits.get(key).players.add(d.id)
  }
  const shared=[...hits.values()].sort((a,b)=>b.players.size-a.players.size)[0]
  best={start,end:group.at(-1).t,size,shared:shared?.players.size>1?{spell:shared.spell,count:shared.players.size}:null}
 }
 return best
}

// Other attempts only. A zero baseline has no meaningful percentage difference.
export function benchmark(samples,player){
 const previous=samples.map(s=>s.players.find(p=>p.name===player.name)).filter(p=>p?.dps!=null&&p.hps!=null)
 if(!previous.length||player.dps==null)return null
 const median=key=>{
  const a=previous.map(p=>p[key]).sort((a,b)=>a-b)
  return (a[Math.floor(a.length/2)]+a[Math.floor((a.length-1)/2)])/2
 }
 return {count:previous.length,dps:median('dps'),hps:median('hps')}
}
export function fightReport(data,pull,model,mechanics=buildMechanics(model,pull.duration)){
 const summary=attempt(data,pull)
 const deaths=[...data.deaths].sort(byTime).map(d=>{
  const recent=(d.recent||[]).filter(e=>e.t>=d.t-10000&&e.t<=d.t).sort(byTime)
  const hit=lastHit({t:d.t,recent})
  return {t:d.t,id:d.id,name:model.label(d.id),recent,hit,
   incoming:sum(recent,e=>e.heal?0:effective(e)),received:sum(recent,e=>e.heal?effective(e):0),
   shields:sum(recent,e=>e.absorb?effective(e):0)}
 })
 const wave=deathWave(deaths)
 const marks=mechanics.filter(c=>c.kind==='mark')
 const persons=summary.players.map((p,i)=>{
  const u=data.players[i],output=[[],[]]
  for(const [t,k,amount,over,spell,absorb,pet,target,spellId] of u.output||[]){
   output[k].push({t,amount,over,spell,absorb,pet,target,spellId})
  }
  const taken=model.taken.filter(e=>e.target===p.id),controls=model.controls.filter(e=>e.source===p.id&&e.action!=='失败')
  const deathsFor=deaths.filter(d=>d.id===p.id)
  const assigned=marks.filter(c=>c.target===p.id).map(c=>{
   const dispel=c.end!=null&&model.controls.find(e=>e.action==='驱散'&&e.extraId===c.spellId&&
    e.target===p.id&&e.t>=c.t&&Math.abs(e.t-c.end)<=100)
   return {...c,dispel:dispel?model.label(dispel.source):null}
  })
  const bossDamage=model.bosses.size&&output[0].length&&output[0].every(e=>e.target)?
   sum(output[0],e=>model.bosses.has(e.target)?e.amount:0):null
  const casts=model.playerCasts.filter(e=>e.source===p.id&&e.end!=null&&e.status!=='已打断')
  const peak=taken.reduce((max,e)=>!max||e.amount>max.amount?e:max,null)
  return {...p,unit:u,attacks:breakdown(output[0]),heals:breakdown(output[1]),hits:breakdown(taken),
   over:sum(output[1],e=>e.over||0),absorb:sum(output[1],e=>e.absorb?e.amount:0),
   pet:sum(output[0],e=>e.pet?e.amount:0),taken:data.analysis?sum(taken,e=>e.amount):null,
   peak,controls,assigned,bossDamage,interrupts:controls.filter(e=>e.action==='打断').length,
   dispels:controls.filter(e=>e.action==='驱散'||e.action==='偷取').length,
   casts:casts.length,losses:deathsFor}
 })
 const totalDamage=sum(persons,p=>p.damage||0),totalHealing=sum(persons,p=>p.healing||0)
 const anchor=wave?.start??deaths[0]?.t??pull.duration
 const start=Math.max(0,anchor-10000),end=Math.min(pull.duration,anchor+5000)
 const incoming=model.taken.filter(e=>e.t>=start&&e.t<=end)
 const pressure=breakdown(incoming)
 const casts=enemyCasts(model)
  .map(e=>({...e,t:e.end!=null&&e.end<=end?e.end:e.t,who:model.label(e.source),
   action:e.end==null||e.end>end?'开始施法':e.status==='已打断'?'被打断':'施放'}))
  .filter(e=>e.t>=start&&e.t<=end)
 const timeline=[...casts,...deaths.filter(e=>e.t>=start&&e.t<=end).map(d=>({
  t:d.t,who:d.name,action:'死亡',spell:d.hit?.spell,spellId:d.hit?.spellId,id:d.id}))].sort(byTime)
 return {summary,persons,totalDamage,totalHealing,deaths,wave,anchor,start,end,pressure,
  incoming:data.analysis?sum(incoming,e=>e.amount):null,timeline,analysis:!!data.analysis,
  absorbs:!!data.includesAbsorbs,pets:!!data.includesPets}
}
