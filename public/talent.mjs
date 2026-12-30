import {talentIndex} from './talent-index.mjs'

export const attributes=['力量','敏捷','耐力','智力','精神','护甲']
export const classes={
 mage:['法师',['奥术','火焰','冰霜'],['arcane','fire','frost']],
 warlock:['术士',['痛苦','恶魔学识','毁灭'],['aff','demo','destruction']],
 druid:['德鲁伊',['平衡','野性战斗','恢复'],['balance','cat',null]],
 hunter:['猎人',['野兽控制','射击','生存'],['hunter','hunter','hunter']],
 paladin:['圣骑士',['神圣','防护','惩戒'],[null,null,'ret']],
 priest:['牧师',['戒律','神圣','暗影'],[null,null,'shadow']],
 rogue:['潜行者',['刺杀','战斗','敏锐'],[null,'combat',null]],
 shaman:['萨满祭司',['元素','增强','恢复'],['elemental','enhance',null]],
 warrior:['战士',['武器','狂怒','防护'],['arms','fury',null]]
}
const nodes=new Map(),bySpell=new Map(),byEntry=new Map()
for(const [cls,trees] of Object.entries(talentIndex))trees.forEach((tree,t)=>tree.forEach(([id,entry,spell,max],i)=>{
 const node={cls,t,i,id,entry,spell,max}
 nodes.set(id,node)
 byEntry.set(entry,node)
 bySpell.set(spell,bySpell.has(spell)?null:node)
}))
export function readProfile(line){
 const body=line.split('COMBATANT_INFO,')[1]
 if(!body)return
 const fields=body.slice(0,body.indexOf('[')).split(',')
 if(fields.length!==26||!fields.slice(1,-1).every(x=>/^\d{1,7}$/.test(x)))return
 const raw=body.match(/\[([^\]]*)\]/)?.[1]
 if(raw==null)return
 const talents=[...raw.matchAll(/\((\d+),(\d+),(\d+)\)/g)].map(m=>m.slice(1,4).map(Number))
 const stats=[2,3,4,5,6,23].map(i=>+fields[i])
 const gear=body.match(/\[\s*\(\d+,\d+,\([^[]*?\]/)?.[0]||''
 const items=[...gear.matchAll(/\((\d+),\d+,\(([^()]*)\)/g)]
 const enchants=items.map(m=>Number(m[2].split(',')[0]))
 const hands=items.slice(15,17).map(m=>{
  if(!Number(m[1]))return null
  const id=m[2].split(',')[1]||'0'
  return /^\d{1,7}$/.test(id)?Number(id):-1
 })
 return {stats,talents,enchants,...hands.length===2?{hands}:{}}
}
export function validProfile(p){
 const num=n=>Number.isSafeInteger(n)&&n>=0&&n<10000000
 return p&&Array.isArray(p.stats)&&p.stats.length===6&&p.stats.every(num)&&
  Array.isArray(p.enchants)&&p.enchants.length<=19&&p.enchants.every(num)&&
  (p.hands===undefined||Array.isArray(p.hands)&&p.hands.length===2&&p.hands.every(n=>n===null||n===-1||num(n)))&&
  Array.isArray(p.talents)&&p.talents.length<=100&&p.talents.every(a=>Array.isArray(a)&&a.length===3&&a.every(num)&&a[2]<=100)
}
export function wclTalents(event){
 const list=event?.talentTree??event?.talents
 if(!Array.isArray(list)||!list.length)return
 const result=[]
 for(const raw of list){
  if(!raw)return
  const n=nodes.get(+(raw.nodeID??raw.nodeId))||byEntry.get(+(raw.entryID??raw.entryId))||bySpell.get(+(raw.spellID??raw.spellId??raw.id))||nodes.get(+raw.id)
  const rank=Number(raw.rank??raw.points??raw.pointsSpent)
  if(!n||!Number.isInteger(rank)||rank<0||rank>n.max)return
  if(rank)result.push([n.id,n.entry,rank])
 }
 return result.length?result:undefined
}
export function buildTalents(talents=[]){
 const ranks=new Map(),points=[0,0,0],unknown=[]
 let cls
 for(const [id,entry,rank] of talents){
  const n=nodes.get(id)
  if(!n||n.entry!==entry||rank>n.max||!rank||ranks.has(id)||cls&&cls!==n.cls){unknown.push(id);continue}
  cls=n.cls;ranks.set(id,rank);points[n.t]+=rank
 }
 if(!cls)return {ranks,unknown,points,code:'',spec:''}
 const [name,trees,specs]=classes[cls]
 const major=points.indexOf(Math.max(...points))
 const spec=points.filter(n=>n===points[major]).length===1?specs[major]:''
 const total=points.reduce((a,b)=>a+b,0)
 const code=unknown.length||total>51?'':talentIndex[cls].map(tree=>tree.map(([id])=>ranks.get(id)||0).join('').replace(/0+$/,'')).join('-').replace(/-+$/,'')
 return {cls,name,trees,spec:spec||'',points,ranks,unknown,total,code}
}
export function differences(p,prev){
 const stats=[],talents=[]
 if(!p||!prev)return {stats,talents}
 p.stats.forEach((n,i)=>{if(n!==prev.stats[i])stats.push({i,old:prev.stats[i],value:n})})
 const ranks=q=>new Map(q.talents.map(([id,,rank])=>[id,rank]))
 const a=ranks(prev),b=ranks(p)
 for(const id of new Set([...a.keys(),...b.keys()])){
  const old=a.get(id)||0,value=b.get(id)||0
  if(old!==value)talents.push({id,old,value})
 }
 return {stats,talents}
}
export function snapshotGear(person){
 if(!person)return
 return person.gear.map(([id,lvl,enchant],i)=>[id,lvl,person.profile?.enchants[i]||enchant||0])
}
export function memberFor(list,name){
 const exact=list.find(p=>p.person===name)
 if(exact)return exact
 const matches=list.filter(p=>p.person.split('-')[0]===name.split('-')[0]&&(!name.includes('-')||!p.person.includes('-')))
 return matches.length===1?matches[0]:undefined
}
export function lookupNode(id){return nodes.get(id)}
