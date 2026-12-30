// Normalise once per pull. All times and durations in this module are milliseconds.
export function buildAuras(data,duration,knownBuffs={}){
 const active=new Map(),windows=[],names=new Map(),first=new Map()
 const events=data.analysis?.auras||[]
 const key=(id,spell)=>id+':'+spell
 for(const [, ,target,id,name,debuff] of events){
  names.set(id,name)
  if(!first.has(key(target,id)))first.set(key(target,id),debuff)
 }
 function open(t,source,target,spellId,spell,debuff,dose,initial=false){
  const group=key(target,spellId)
  if(!active.has(group))active.set(group,new Map())
  const w={t,end:duration,source,target,spellId,spell,debuff,initial,changes:[[t,initial?'开战快照':'获得',dose||1]]}
  active.get(group).set(source,w);windows.push(w)
  return w
 }
 // Only seed auras explicitly recorded on the pull. A snapshot without type
 // cannot distinguish a buff from a debuff, so don't guess from the spell name.
 for(const p of data.players){
  for(const id of p.preparation?.auras||[]){
   const type=first.get(key(p.id,id))??(knownBuffs[id]?0:null)
   if(type!=null)open(0,null,p.id,id,names.get(id)||knownBuffs[id],type,1,true)
  }
 }
 for(const [t,source,target,id,name,type,op,dose] of events){
  const group=active.get(key(target,id))
  let w=group?.get(source)||group?.get(null)
  if(!w&&op==='-'&&group?.size===1)w=group.values().next().value
  if(op==='-'||op==='↓'&&dose===0){
   if(w){
    w.end=t;w.removed=true
    group.delete(w.source)
   }
   continue
  }
  if(!w){
   w=open(t,source,target,id,name,type,dose)
   if(op!=='+')w.changes[0][1]=op==='~'?'刷新':op==='↑'?'叠加':'减层'
  }else{
   if(!w.source&&source){group.delete(null);w.source=source;group.set(source,w)}
   w.changes.push([t,op==='↑'?'叠加':op==='↓'?'减层':'刷新',dose??w.changes.at(-1)[2]])
  }
 }
 return windows
}

export function overlaps(e,start,end,duration,live=false){
 return (e.t<end||e.t===end&&(live||end===duration))&&(e.end>e.t?e.end>start:e.t>=start)
}
export function auraRows(windows,start,end,duration,live=false){
 const groups=new Map()
 for(const w of windows){
  if(!overlaps(w,start,end,duration,live))continue
  const k=w.target+':'+w.spellId
  if(!groups.has(k))groups.set(k,{...w,windows:[],count:0,refresh:0,peak:0,active:0,time:0,until:start})
  const r=groups.get(k)
  r.windows.push(w)
  // Simultaneous effects from different casters cover the same time only once.
  const right=Math.min(end,w.end)
  r.time+=Math.max(0,right-Math.max(r.until,w.t,start))
  r.until=Math.max(r.until,right)
  let stacks=0
  for(const [t,action,n] of w.changes){
   if(t>end||t===end&&!live&&end!==duration)break
   if(t>=start){
    if(action==='获得')r.count++
    if(action==='刷新')r.refresh++
    r.peak=Math.max(r.peak,n)
   }else stacks=n
  }
  r.peak=Math.max(r.peak,stacks)
  if(w.t<=end&&(w.end>end||!w.removed&&w.end===end))r.active++
 }
 return [...groups.values()].map(r=>({...r,uptime:r.time/Math.max(1,end-start)})).sort((a,b)=>b.time-a.time||b.count-a.count)
}
export function activeAura(w,t){
 if(t<w.t||t>w.end||w.removed&&t===w.end)return null
 return {stacks:w.changes.findLast(c=>c[0]<=t)?.[2]||1,remaining:w.removed?w.end-t:null}
}

export function buildAnalysis(data,duration,knownBuffs){
 const players=new Set(data.players.map(v=>v.id)),bosses=new Set(data.focus)
 const labels=new Map(Object.entries(data.analysis?.names||{}))
 for(const u of [...data.players,...data.enemies])labels.set(u.id,u.label||u.name)
 const label=id=>labels.get(id)||'未知来源'
 const damage=[],healing=[]
 for(const u of data.players)for(const [t,metric,amount,over,spell,absorb,pet,target,spellId] of u.output||[]){
  if(!target)continue
  ;(metric?healing:damage).push({t,source:u.id,target,spellId,spell,amount,over,absorb,pet})
 }
 const time=(a,b)=>a.t-b.t
 damage.sort(time);healing.sort(time)
 const taken=(data.analysis?.taken||[]).map(([t,source,target,spellId,spell,amount,over])=>
  ({t,source,target,spellId,spell,amount:Math.max(0,amount-over),over}))
 const auras=buildAuras(data,duration,knownBuffs)
 const controls=(data.analysis?.controls||[]).map(([t,actor,target,spellId,spell,action,extraId,extra,owner])=>
  ({t,source:owner||actor,target,spellId,spell,action,extraId,extra,pet:owner?label(actor):null}))
 const casts=[],open=new Map()
 // Do not infer an interrupt from a missing completion or count an instant twice.
 const streams=[...data.events.filter(e=>e.action==='开始'||e.action==='施放'),
  ...controls.filter(c=>c.action==='打断')].sort(time)
 for(const e of streams){
  if(e.action==='打断'){
   const prev=open.get(e.target)
   if(prev&&prev.spellId===e.extraId){
    e.delay=e.t-prev.t;prev.status='已打断';prev.end=e.t;prev.by=e.source
    open.delete(e.target)
   }
   continue
  }
  const prev=open.get(e.id)
  if(e.action==='开始'){
   const cast={t:e.t,source:e.id,target:e.target,spell:e.spell,spellId:e.spellId,status:'仅读条'}
   casts.push(cast);open.set(e.id,cast)
  }else if(prev&&prev.spellId===e.spellId&&prev.spell===e.spell){
   prev.end=e.t;prev.status='施放成功';prev.target=e.target||prev.target
   if(e.facing!=null)prev.facing=e.facing
   open.delete(e.id)
  }else casts.push({t:e.t,source:e.id,target:e.target,spell:e.spell,spellId:e.spellId,status:'瞬发或仅见成功',end:e.t,facing:e.facing})
 }
 const auraIndex=new Map()
 for(const w of auras){
  const k=w.target+':'+w.spellId
  if(!auraIndex.has(k))auraIndex.set(k,[])
  auraIndex.get(k).push(w)
 }
 for(const c of controls)if(c.action!=='打断'&&c.action!=='失败'){
  const ws=auraIndex.get(c.target+':'+c.extraId)||[]
  const found=ws.filter(w=>!w.initial&&w.t<=c.t&&w.end>=c.t-100)
  if(found.length===1)c.delay=c.t-found[0].t
 }
 return {players,bosses,labels,label,damage,healing,taken,controls,casts,auras,
  buffs:auras.filter(w=>!w.debuff),debuffs:auras.filter(w=>w.debuff),
  playerCasts:casts.filter(c=>players.has(c.source)),bossCasts:casts.filter(c=>bosses.has(c.source)),
  interrupts:controls.filter(c=>c.action==='打断'),dispels:controls.filter(c=>c.action!=='打断')}
}

export function totals(events,by){
 const map=new Map()
 for(const e of events){
  const k=by(e)
  if(!map.has(k))map.set(k,{key:k,amount:0,over:0,absorb:0,pet:0,peak:0,count:0,events:[]})
  const r=map.get(k)
  r.amount+=e.amount;r.over+=e.over
  if(e.pet)r.pet+=e.amount
  if(e.absorb)r.absorb+=e.amount
  r.peak=Math.max(r.peak,e.amount)
  r.count++;r.events.push(e)
 }
 return [...map.values()].sort((a,b)=>b.amount-a.amount||b.count-a.count)
}

// Segment boundaries are observed cast starts or health samples, not guessed
// encounter phases. Collapse simultaneous triggers of the same spell.
export function segments(data,model,criterion,end){
 const marks=[0]
 if(criterion==='hp'){
  const boss=data.enemies.find(e=>e.id===data.focus[0])
  let threshold=75
  for(const p of boss?.points||[]){
   if(p.t>end)break
   if(p.max>0&&threshold>0&&p.hp/p.max<=threshold/100){
    marks.push(p.t)
    while(threshold>0&&p.hp/p.max<=threshold/100)threshold-=25
   }
  }
 }else if(criterion){
  for(const c of model.bossCasts)if(c.t<=end&&String(c.spellId)===criterion)marks.push(c.t)
 }
 const edges=[...new Set([...marks,end])]
 return edges.slice(1).map((t,i)=>[edges[i],t])
}
