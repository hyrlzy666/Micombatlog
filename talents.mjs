import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {talentIndex} from './public/talent-index.mjs'

const cache=new URL('./wowhead-cache/talents/',import.meta.url)
const catalog=new URL('forever-zhcn.json',cache)
const pending=new Map()
let loaded
async function once(key,fn){
 if(!pending.has(key))pending.set(key,fn().finally(()=>pending.delete(key)))
 return pending.get(key)
}
async function download(url){
 for(let attempt=0;;attempt++){
  try{
   const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(12000)})
   if(!r.ok)throw Error('Wowhead '+r.status)
   return r
  }catch(e){if(attempt>=2)throw e}
 }
}
export function parseTalentData(text){
 // Read only the JSON object embedded in the calculator's data response.
 const marker='WH.setPageData("wow.talentCalcClassic.classicplus.data",'
 const start=text.indexOf(marker)
 if(start<0)throw Error('未找到无限服天赋数据')
 const data=JSON.parse(text.slice(start+marker.length,text.indexOf(');',start)))
 const known=new Map(Object.values(talentIndex).flat(2).map(([id,,spell,max])=>[id,{spell,max}]))
 const result={}
 for(const tree of Object.values(data.talents))for(const t of Object.values(tree)){
  const meta=known.get(t.id)
  if(!meta||!t.ranks.includes(meta.spell)||t.ranks.length!==meta.max||!/^[a-z0-9_-]+$/i.test(t.icon))continue
  const clean=s=>String(s||'').replace(/<!--[\s\S]*?-->|<[^>]+>/g,'').replaceAll('&nbsp;',' ').trim()
  result[t.id]={name:clean(t.name),icon:t.icon,desc:t.ranks.map((_,i)=>clean(t.descriptions[i+1]))}
 }
 if(!Object.keys(result).length)throw Error('天赋版本不兼容')
 return result
}
export async function saveTalentData(text){
 const data=parseTalentData(text)
 await mkdir(cache,{recursive:true})
 await writeFile(catalog,JSON.stringify(data))
 return loaded=data
}
export function talentCatalog(){
 return once('catalog',async()=>{
  if(loaded)return loaded
  try{return loaded=JSON.parse(await readFile(catalog,'utf8'))}catch{}
  const page=await (await download('https://www.wowhead.com/forever/talent-calc/shaman')).text()
  const url=page.match(/https:\/\/nether\.wowhead\.com\/forever\/data\/talents-classic\?[\w=&;.-]+/)?.[0]
  if(!url)throw Error('未找到天赋计算器')
  return saveTalentData(await (await download(url.replaceAll('&amp;','&')+'&locale=4')).text())
 })
}
export async function talentIcon(id){
 const icon=(await talentCatalog())[id]?.icon
 if(!icon||!/^[a-z0-9_-]+$/i.test(icon))throw Error('未知天赋')
 return once(icon,async()=>{
  const path=new URL(icon+'.jpg',cache)
  try{return await readFile(path)}catch{}
  const jpg=Buffer.from(await (await download('https://wow.zamimg.com/images/wow/icons/large/'+icon+'.jpg')).arrayBuffer())
  if(jpg[0]!==255||jpg[1]!==216||jpg.length>200000)throw Error('无效天赋图标')
  await writeFile(path,jpg)
  return jpg
 })
}
