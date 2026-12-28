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
  if(old?.localeSource==='wowhead-classic'&&old.title===title&&old.icon===d.icon&&item.name===title){
   item.name=old.name
   item.localeSource=old.localeSource
  }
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
export function spellLines(html){
 const clean=String(html||'').replace(/<\/?(?:div|th|p)\b[^>]*>/gi,'<br>').replace(/<span[^>]*wowhead-tooltip-requirements[^>]*>/gi,'<br>')
 return lines(clean).filter(v=>!/^需要/.test(v)).slice(0,12)
}
async function loadSpellInfo(id){
 const path=new URL('spell-'+id+'.json',base)
 try{return JSON.parse(await readFile(path,'utf8'))}catch{}
 const d=await (await request('https://nether.wowhead.com/forever/tooltip/spell/'+id+'?locale=4')).json()
 if(!d.name)throw Error('缺少技能资料')
 const info={name:d.name,icon:d.icon,desc:spellLines(d.tooltip),buff:spellLines(d.buff)}
 await mkdir(base,{recursive:true})
 const tmp=new URL('spell-'+id+'.'+process.pid+'.json.tmp',base)
 await writeFile(tmp,JSON.stringify(info))
 await rename(tmp,path)
 return info
}
async function loadSpellIcon(id,icon){
 const path=new URL('spell-'+id+'.jpg',base)
 try{return await readFile(path)}catch(e){if(e.code!=='ENOENT')throw e}
 if(typeof icon!=='string'||!/^[a-z0-9_-]{1,120}$/i.test(icon))throw Error('缺少技能图标')
 const data=Buffer.from(await (await request('https://wow.zamimg.com/images/wow/icons/large/'+icon+'.jpg')).arrayBuffer())
 if(data[0]!==255||data[1]!==216||data.length>200000)throw Error('技能图标格式错误')
 await mkdir(base,{recursive:true})
 const tmp=new URL('spell-'+id+'.'+process.pid+'.tmp',base)
 await writeFile(tmp,data)
 await rename(tmp,path)
 return data
}
async function loadSpell(id){
 const info=await loadSpellInfo(id).catch(()=>null)
 const jpg=await loadSpellIcon(id,info?.icon).catch(()=>null)
 if(!info&&!jpg)throw Error('暂无技能资料')
 return {...info,src:jpg?'data:image/jpeg;base64,'+jpg.toString('base64'):null}
}
export async function spellInfo(id){
 if(!safeID(id))throw Error('技能 ID 无效')
 const key='spell-'+id
 if(!ongoing.has(key))ongoing.set(key,loadSpell(id).finally(()=>ongoing.delete(key)))
 return ongoing.get(key)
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

