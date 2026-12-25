import {readFile,mkdir,writeFile,rename} from 'node:fs/promises'
const base=new URL('./wowhead-cache/',import.meta.url)
const ongoing=new Map()
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const url=id=>'https://nether.wowhead.com/forever/tooltip/item/'+id+'?locale=4'
export const seed=[17075,17068,17078,18813,17064,17067,18205,228166,278551,228162,228165,278550,279047,278548,278552,278549,18404,18403,18406,252605]
const aliases={17075:'放血者维斯卡格',17068:'死亡召唤者',17078:'萨菲隆斗篷',18813:'禁锢之戒',17064:'龙鳞碎片',17067:'上古角石魔典',18205:'艾斯卡达尔的项圈',18404:'奥妮克希亚龙牙坠饰',18406:'奥妮克希亚龙血护符'}
const safeID=id=>Number.isSafeInteger(id)&&id>0&&id<=9999999
export function lines(html){
 return html.replace(/<!--[\s\S]*?-->/g,'').replace(/<table[^>]*>/gi,'\n').replace(/<br\s*\/?>|<\/tr>/gi,'\n').replace(/<\/td>/gi,'  ').replace(/<[^>]*>/g,'').replace(/&nbsp;|&#160;/g,' ').replaceAll('&quot;','"').replaceAll('&amp;','&').replaceAll('&#39;',"'").replace(/[\x00-\x09\x0B-\x1F\u200B]/g,'').split('\n').map(s=>s.trim().replace(/[ \t]+/g,' ')).filter(s=>s&&!/^售价|^Sell Price/.test(s)).slice(1,40)
}
async function request(path){
 for(let retry=0;;retry++){
  try{
   const r=await fetch(path,{signal:AbortSignal.timeout(9000),redirect:'error'})
   if(!r.ok)throw Object.assign(Error('Wowhead 返回 '+r.status),{status:r.status})
   return r
  }catch(e){if(retry||e.status)throw e;await wait(500)}
 }
}
export async function cached(id){
 try{return JSON.parse(await readFile(new URL(id+'.json',base),'utf8'))}catch{return null}
}
async function load(id){
 const old=await cached(id)
 if(old&&Date.now()-old.fetched<7*86400000)return old
 try{
  const d=await (await request(url(id))).json()
  if(!d.name||!d.tooltip||!/^[a-z0-9_-]+$/i.test(d.icon))throw Error('无效资料')
  const title=d.name.replace(/^\[|\]$/g,'')
  const desc=lines(d.tooltip)
  const item={id,name:/[\u4e00-\u9fff]/.test(title)?title:aliases[id]||title,title,icon:d.icon,quality:d.quality,level:Number(d.tooltip.match(/<!--ilvl-->(\d+)/)?.[1])||0,desc,fetched:Date.now()}
  const jpg=Buffer.from(await (await request('https://wow.zamimg.com/images/wow/icons/large/'+d.icon+'.jpg')).arrayBuffer())
  if(jpg[0]!==255||jpg[1]!==216||jpg.length>200000)throw Error('无效图标')
  await mkdir(base,{recursive:true})
  for(const [ext,value] of [['jpg',jpg],['json',JSON.stringify(item)]]){
   const path=new URL(id+'.'+ext,base),temp=new URL(id+'.'+process.pid+'.'+ext+'.tmp',base)
   await writeFile(temp,value);await rename(temp,path)
  }
  return item
 }catch(e){if(old)return {...old,stale:true};throw e}
}
export async function item(id){
 if(!safeID(id))throw Error('物品 ID 无效')
 if(!ongoing.has(id))ongoing.set(id,load(id).finally(()=>ongoing.delete(id)))
 return ongoing.get(id)
}
export async function image(id){
 if(!safeID(id))throw Error('无效 ID')
 return readFile(new URL(id+'.jpg',base))
}
export async function search(q){
 if(!q||q.length>80)throw Error('请输入物品名称')
 const path='https://www.wowhead.com/forever/'+(/[\u4e00-\u9fff]/.test(q)?'cn/':'')+'search/suggestions-template?q='+encodeURIComponent(q)
 const data=await (await request(path)).json()
 return data.results.filter(r=>r.type===3&&safeID(r.id)).slice(0,12).map(({name,id,quality})=>({id,name,quality}))
}
export async function catalog(){
 return (await Promise.all(seed.map(cached))).filter(Boolean)
}

