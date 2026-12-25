// Keep only encounter byte offsets during indexing. Parse one pull at a time.
const stamp=/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s+(\d\d?):(\d\d):(\d\d)(?:\.(\d+))?\s+/
function time(line){
 const m=stamp.exec(line)
 if(!m)return NaN
 const y=Number(m[3]||2000)
 return Date.UTC(y<100?2000+y:y,+m[1]-1,+m[2],+m[4],+m[5],+m[6],Number((m[7]||'').padEnd(3,'0').slice(0,3)))
}
function fields(s){
 const a=[]
 for(const m of s.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g))a.push(m[1]?.replaceAll('""','"')??m[2])
 return a
}
export async function indexLog(file,progress=()=>{}){
 const pulls=[],dec=new TextDecoder()
 let pos=0,open,tail=new Uint8Array(),skipped=0
 function finish(end,until,result){
  if(!open)return
  const duration=until-open.start
  if(duration>=1000&&duration<86400000)pulls.push({...open,end,duration,result})
  else skipped++
  open=null
 }
 function boundary(bytes,offset,end){
  const line=dec.decode(bytes).trimEnd(),t=time(line)
  if(!Number.isFinite(t))return
  const a=fields(line.replace(stamp,''))
  if(a[0]==='ENCOUNTER_START'){
   finish(offset,t,'未结束')
   open={offset,start:t,id:a[1],boss:a[2]||'未知首领',stamp:line.match(stamp)[0].trim().split('.')[0]}
  }else if(a[0]==='ENCOUNTER_END'&&open?.id===a[1])finish(end,t,a[5]==='1'?'击杀':'未击杀')
 }
 let last=''
 // Scan just the ASCII event prefixes, decoding boundary records only.
 for await(const chunk of file.stream()){
  const buf=new Uint8Array(tail.length+chunk.length)
  buf.set(tail);buf.set(chunk,tail.length)
  let i=0,j
  while((j=buf.indexOf(10,i))!==-1){
   let k=i
   while(k<j&&k<i+40&&buf[k]!==58)k++
   if(k>=j||buf[k]!==58){i=j+1;continue}
   k=buf.indexOf(32,k)
   if(k>=i&&k<j){
    while(k<j&&buf[k]===32)k++
    if(buf[k]===69&&buf[k+1]===78&&buf[k+2]===67)boundary(buf.subarray(i,j),pos+i,pos+j+1)
   }
   if(open&&j-i>12&&buf.indexOf(10,j+1)===-1)last=dec.decode(buf.subarray(i,Math.min(j,i+60)))
   i=j+1
  }
  pos+=i;tail=buf.slice(i)
  if(tail.length>1048576)throw Error('单行过长，请选择 UTF-8 战斗日志')
  progress(Math.floor((pos+tail.length)*100/Math.max(1,file.size)))
 }
 if(tail.length)boundary(tail,pos,file.size)
 finish(file.size,time(dec.decode(tail))||time(last),'未结束')
 return {pulls,skipped}
}

const hit=/^(?:SWING_DAMAGE_LANDED|SPELL_DAMAGE|SPELL_PERIODIC_DAMAGE|RANGE_DAMAGE|DAMAGE_SHIELD|ENVIRONMENTAL_DAMAGE)$/
// Only use the player's own casts. Generic procs, targets and pet spells aren't evidence.
const classSpells={
 warrior:'破甲攻击 盾牌格挡 盾牌猛击 英勇打击 顺劈斩 雷霆一击 挫志怒吼 血性狂暴 狂暴姿态 战斗姿态 防御姿态 断筋 旋风斩 斩杀 致死打击 破胆怒吼 压制 拦截',
 paladin:'审判 圣光闪现 圣光术 神圣震击 圣光守望 圣光誓约 神圣之盾 奉献 命令圣印 愤怒圣印 智慧圣印 正义圣印 王者祝福 清洁术 强效力量祝福 圣盾术 召唤军马',
 shaman:'风暴打击 闪电箭 烈焰震击 地震术 冰霜震击 闪电链 灼热图腾 风怒图腾 治疗链 治疗波 次级治疗波 幽魂之狼 元素的召唤',
 hunter:'自动射击 奥术射击 多重射击 毒蛇钉刺 瞄准射击 猎人印记 猎人标记 急速射击 假死 冰冻陷阱 爆炸陷阱 震荡射击',
 priest:'真言术：盾 苦修 快速治疗 恢复 治疗祷言 愈合祷言 强效治疗术 驱散魔法 心灵震爆 精神鞭笞 暗言术：痛 暗言术：灭 心灵之火 噬灵瘟疫',
 druid:'愈合 回春术 迅捷治愈 野性成长 野性赐福 治疗之触 精灵之火 扫击 撕碎 爪击 撕扯 凶猛撕咬 猎豹形态 巨熊形态 槌击 星火术 月火术 虫群 树皮术 生命绽放',
 mage:'奥术冲击 奥术飞弹 火球术 火焰冲击 炎爆术 魔爆术 灼烧 烈焰风暴 闪现术 寒冰箭 寒冰护体 冰枪术 暴风雪 冰霜新星 唤醒',
 rogue:'刺骨 邪恶攻击 切割 剑刃乱舞 佯攻 脚踢 闪避 背刺 出血 毁伤 割裂 消失 伏击 毒伤',
 warlock:'暗影箭 腐蚀术 痛苦诅咒 献祭 烧尽 吸取灵魂 生命分流 吸取生命 暗影灼烧 痛苦无常 灵魂之火 厄运诅咒 恐惧术'
}
const spells=new Map(Object.entries(classSpells).flatMap(([k,v])=>v.split(' ').map(s=>[s,k])))
export function inferClass(casts){
 const scores=new Map()
 for(const e of casts){
  const k=spells.get(e.spell?.replaceAll(':','：'))
  if(k)scores.set(k,(scores.get(k)||0)+1)
 }
 const [first,second]=[...scores].sort((a,b)=>b[1]-a[1])
 return first&&first[1]>(second?.[1]||0)?first[0]:null
}
const sample=/^(?:SWING_DAMAGE(?:_LANDED)?|SPELL_(?:CAST_SUCCESS|(?:PERIODIC_)?(?:DAMAGE|HEAL|ENERGIZE|DRAIN))|DAMAGE_SHIELD|RANGE_DAMAGE|ENVIRONMENTAL_DAMAGE)$/
export async function readPull(file,pull){
 const units=new Map(),events=[],deaths=[],lastHit=new Map(),incoming=new Map()
 let hasLanded=false
 function unit(id,name){
  if(!id||!name||name==='nil'||!(/^(Player|Creature|Vehicle)-/.test(id)))return
  if(!units.has(id))units.set(id,{id,name,player:id.startsWith('Player-'),points:[],casts:[],deaths:[],max:0})
  return units.get(id)
 }
 function line(s){
  const t=time(s)-pull.start
  if(!(t>=0&&t<=pull.duration))return
  const raw=s.replace(stamp,''),kind=raw.split(',',1)[0]
  if(!sample.test(kind)&&!['UNIT_DIED','SPELL_CAST_START','SPELL_INTERRUPT','SPELL_RESURRECT'].includes(kind))return
  const a=fields(raw.trimEnd())
  const src=unit(a[1],a[2]),dst=unit(a[5],a[6])
  if(kind==='UNIT_DIED'&&dst?.player){
   const hit=lastHit.get(dst.id)
   const recent=(incoming.get(dst.id)||[]).filter(e=>e.t>=t-10000&&e.t<=t)
   const d={t,id:dst.id,spell:hit&&t-hit.t<=3000?hit.spell:'',spellId:hit&&t-hit.t<=3000?hit.spellId:null,source:hit&&t-hit.t<=3000?hit.source:'',recent}
   dst.deaths.push(d);deaths.push(d)
   lastHit.delete(dst.id)
   return
  }
  if(src&&['SPELL_CAST_SUCCESS','SPELL_CAST_START','SPELL_INTERRUPT','SPELL_RESURRECT'].includes(kind)){
   const e={t,id:src.id,spell:a[10]||a[9],spellId:/^[1-9]\d{0,6}$/.test(a[9])?Number(a[9]):null,target:dst?.id,action:({SPELL_CAST_START:'开始',SPELL_CAST_SUCCESS:'施放',SPELL_INTERRUPT:'打断',SPELL_RESURRECT:'复活术'})[kind]}
   src.casts.push(e);events.push(e)
  }
  // The advanced block identifies its owner explicitly. It may refer to either side.
  const env=kind==='ENVIRONMENTAL_DAMAGE',swing=kind.startsWith('SWING_')
  const k=swing?9:env?(a[9]===a[5]?9:10):12
  const heal=kind==='SPELL_HEAL'||kind==='SPELL_PERIODIC_HEAL'
  if(kind==='SWING_DAMAGE_LANDED')hasLanded=true
  if(dst?.player&&(heal||hit.test(kind)||kind==='SWING_DAMAGE')){
   // Version 22 has a 19-field unit block, then amount, original amount and excess.
   // Environmental damage can put the hazard name after the unit block.
   const block=a[k]===a[5]||a[k]===a[1]
   const start=k+(block?19:0)+(env&&k===9?1:0)
   const spell=swing?'近战攻击':env?(k===9?a[start-1]:a[9]):a[10]
   const source=src?.name||(a[2]!=='nil'&&a[2])||(env?'环境':'未知来源')
   const spellId=!env&&!swing&&/^[1-9]\d{0,6}$/.test(a[9])?Number(a[9]):null
   if(!heal)lastHit.set(dst.id,{t,spell,source,spellId})
   const amount=Number(a[start]),excess=Math.max(0,Number(a[start+2])||0)
   if(Number.isSafeInteger(amount)&&amount>=0){
    const hp=block&&a[k]===dst.id&&+a[k+3]>0&&+a[k+2]>=0?+a[k+2]:null
    if(!incoming.has(dst.id))incoming.set(dst.id,[])
    const list=incoming.get(dst.id)
    while(list.length&&list[0].t<t-10000)list.shift()
    list.push({t,spell,spellId,source,sourceId:a[1],heal,amount,excess,hp,rawSwing:kind==='SWING_DAMAGE'})
   }
  }
  if(!sample.test(kind)||a.length<k+19)return
  const u=a[k]===a[1]?src:a[k]===a[5]?dst:null
  if(!u)return
  const hp=+a[k+2],max=+a[k+3],x=+a[k+14],y=+a[k+15]
  if(!Number.isFinite(hp+max)||hp<0||max<=0||hp>max)return
  const located=Number.isFinite(x+y)&&Math.abs(x)<100000&&Math.abs(y)<100000&&(x!==0||y!==0)
  u.points.push({t,hp,max,x:located?x:null,y:located?y:null})
  u.max=Math.max(max,u.max)
 }
 const stream=file.slice(pull.offset,pull.end).stream().pipeThrough(new TextDecoderStream())
 let tail=''
 for await(const text of stream){
  const lines=(tail+text).split('\n')
  tail=lines.pop()
  for(const l of lines)line(l)
 }
 if(tail)line(tail)
 const byTime=(a,b)=>a.t-b.t
 // In logs with paired melee events only the LANDED copy describes the victim.
 for(const d of deaths)d.recent=d.recent.filter(e=>!hasLanded||!e.rawSwing).sort(byTime)
 const players=[],enemies=[]
 for(const u of units.values()){
  u.points.sort(byTime);u.casts.sort(byTime);u.deaths.sort(byTime)
  u.positions=u.points.filter(p=>p.x!=null)
  if(u.player)players.push(u)
  else if(u.points.length||u.casts.length)enemies.push(u)
 }
 enemies.sort((a,b)=>b.max-a.max||b.casts.length-a.casts.length)
 const main=enemies.find(e=>e.name===pull.boss)
 const focus=main?[main]:enemies.filter(e=>e.max>=enemies[0].max*.25).slice(0,4)
 for(const p of players){
  p.classKey=inferClass(p.casts)
  const short=p.name.split('-')[0]
  p.label=players.some(o=>o!==p&&o.name.split('-')[0]===short)?p.name:short
 }
 for(const n of enemies)n.label=n.name
 return {players,enemies,focus:focus.map(e=>e.id),events:events.sort(byTime),deaths:deaths.sort(byTime)}
}

export function indexAt(list,t){
 let l=0,r=list.length
 while(l<r){
  const m=(l+r)>>1
  if(list[m].t<=t)l=m+1
  else r=m
 }
 return l-1
}
export function stateAt(u,t){
 const p=u.points[indexAt(u.points,t)],d=u.deaths[indexAt(u.deaths,t)]
 const dead=!!d&&(!p||p.t<=d.t||!p.hp)
 const i=indexAt(u.positions,t),pos=u.positions[i],next=u.positions[i+1]
 const cast=u.casts[indexAt(u.casts,t)]
 const state={p,dead,cast:cast&&t-cast.t<1800&&!dead?cast:null,i}
 if(!pos||t-pos.t>5000)return state
 let {x,y}=pos
 if(!dead&&next&&next.t-pos.t<=1500&&Math.hypot(next.x-x,next.y-y)<=15&&pos.hp&&next.hp){
  const a=(t-pos.t)/(next.t-pos.t)
  x+=(next.x-x)*a;y+=(next.y-y)*a
 }
 return {...state,x,y,age:t-pos.t}
}

if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope){
 self.onmessage=async({data:{file,pull}})=>{
  try{
   if(pull)postMessage({data:await readPull(file,pull)})
   else postMessage(await indexLog(file,progress=>postMessage({progress})))
  }catch(e){postMessage({error:e.message||'无法解析日志'})}
 }
}
