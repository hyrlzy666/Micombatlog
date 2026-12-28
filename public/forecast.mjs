import {wclTalents} from './talent.mjs'
export const specs={balance:'平衡德',cat:'猫德',shadow:'暗牧',elemental:'元素萨',enhance:'增强萨',ret:'惩戒骑',hunter:'猎人',aff:'痛苦术',destruction:'毁灭术',demo:'恶魔术',arcane:'奥法',fire:'火法',frost:'冰法',arms:'武器战',fury:'狂暴战',combat:'战斗贼'}
export const number=n=>Number(n.toFixed(2)).toLocaleString('zh-CN',{maximumFractionDigits:2})
export const signed=n=>(n>0?'+':'')+number(n)
export const seconds=n=>number(n)+' 秒'
export const durationLabel=n=>Math.abs(n)<.005?'时长基本不变':(n>0?'缩短 ':'延长 ')+seconds(Math.abs(n))
const pos=n=>Number.isFinite(n)&&n>0&&n<1e9
const name=s=>typeof s==='string'&&s.trim().length>0&&s.length<=80
export function forecast(input){
 const {boss,duration,team,fixed=0,rows,source}=input
 if(!name(boss)||!pos(duration)||duration>7200||!pos(team)||!Number.isFinite(fixed)||fixed<0||fixed>=duration)throw Error('请核对首领、团队 DPS、击杀时长和固定耗时')
 if(!['WCL','录入','CombatLog'].includes(source)||!Array.isArray(rows)||!rows.length||rows.length>80)throw Error('至少完成一名团员的新旧配装对比')
 const seen=new Set()
 let covered=0
 const ranked=rows.map(r=>{
  if(!name(r.person)||seen.has(r.person.trim()))throw Error('参团者名称为空或重复')
  seen.add(r.person.trim())
  if(![r.actual,r.before,r.after].every(pos)||!name(r.upgrade)||!name(r.method))throw Error('请核对 '+r.person+' 的实战、模拟 DPS 和装备')
  if(r.uncertainty!==undefined&&(!Number.isFinite(r.uncertainty)||r.uncertainty<0))throw Error('跑分误差不合法')
  const ratio=r.after/r.before-1,delta=r.actual*ratio
  if(!Number.isFinite(delta)||ratio>100||ratio<=-1)throw Error('提升比例异常，请检查跑分单位')
  covered+=r.actual
  return {...r,delta,ratio,next:r.actual+delta}
 }).sort((a,b)=>b.delta-a.delta)
 if(covered>team+0.01)throw Error('已对比成员的实战 DPS 合计超过全团，请核对同一场击杀数据')
 const delta=ranked.reduce((n,r)=>n+r.delta,0),next=team+delta
 if(!(next>0))throw Error('预测团队 DPS 无效')
 const time=fixed+(duration-fixed)*team/next
 if(!Number.isFinite(time))throw Error('时长数据有误')
 const leaders=ranked.filter(r=>r.delta>=.005&&r.delta.toFixed(2)===ranked[0].delta.toFixed(2))
 return {ranked,leaders,delta,next,time,saved:duration-time,covered}
}
export function parseScore(text){
 const s=text.trim().replace(/[,，]/g,'')
 if(/计算中|正在模拟|结果过期|已过期/.test(s))throw Error('请等待 WoWSimsCN 完成跑分并确认结果最新')
 const matches=[...s.matchAll(/DPS\s*[:：]?\s*(\d+(?:\.\d+)?)/gi)]
 const n=Number(matches.length===1?matches[0][1]:s)
 if(!pos(n))throw Error('请填写单次模拟 DPS 数字或粘贴含 DPS 的结果')
 return n
}
export function wclRef(text){
 const s=text.trim()
 if(/^[a-zA-Z0-9]{16}$/.test(s))return {code:s}
 let u
 try{u=new URL(s)}catch{}
 const code=u?.pathname.match(/^\/reports\/([a-zA-Z0-9]{16})(?:\/|$)/)?.[1]
 if(!code||!/(^|\.)warcraftlogs\.com$/i.test(u.hostname))throw Error('请粘贴 Warcraft Logs 报告链接或 16 位报告码')
 return {code,fight:Number(u.searchParams.get('fight')||new URLSearchParams(u.hash.slice(1)).get('fight'))||undefined}
}
export function wclData(input,fightId){
 const r=input.data?.reportData?.report??input.reportData?.report??input
 const fights=r.fights?.filter(f=>f.kill===true&&f.endTime>f.startTime)
 const f=fights?.find(f=>f.id===fightId)||(fights?.length===1&&!fightId?fights[0]:null)
 if(!f)throw Error('请选择一场完整击杀，未击杀记录不能用于推算击杀时间')
 const duration=(f.endTime-f.startTime)/1000
 const data=r.table?.data??r.table
 const combat=r.events?.data||[]
 const details=Object.values(r.playerDetails?.data?.playerDetails||{}).flat()
 const players=(data?.entries||[]).filter(e=>e.name&&e.total>0&&!['NPC','Pet'].includes(e.type)).map(e=>{
  const info=combat.find(c=>c.sourceID===e.id)||{}
  const detail=details.find(p=>p.id===e.id)?.combatantInfo
  const gear=info.gear||detail?.gear||e.gear||[]
  const talents=wclTalents(info)||wclTalents(detail)||wclTalents(e)
  const slots=Array.from({length:19},()=>[0,0,0])
  for(const [i,g] of gear.entries()){
   const slot=Number(g?.slot??i)
   if(g?.id>0&&slots[slot])slots[slot]=[Number(g.id),Number(g.itemLevel)||0,Number(g.permanentEnchant)||0]
  }
  return {person:e.name,actual:e.total/duration,gear:slots,...talents?{talents}:{}}
 })
 if(!players.length)throw Error('未找到该次击杀的 DamageDone 表')
 if(new Set(players.map(p=>p.person)).size!==players.length)throw Error('存在同名角色，请用带服务器名的明细录入')
 return {boss:f.name,duration,players,team:players.reduce((n,p)=>n+p.actual,0)}
}

