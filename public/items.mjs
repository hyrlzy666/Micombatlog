import {quality} from './model.mjs'
// Chinese client names for Forever items with English-only Wowhead tooltips.
export const hyjalNames={
 278206:'唤梦者面甲',
 278513:'陨落王国腰带',
 278420:'无形低语长袍',
 278418:'窒息护手',
 279491:'雄鹿语者腰带',
 278430:'腐皮护手',
 279028:'守望者的腐化肩铠',
 278474:'哀悼腿甲',
 279029:'哨兵的腐化肩铠',
 278250:'孢子绽放护腕',
 278239:'逝命护手',
 279489:'唤星者腰索',
 278254:'陨落守卫裹足',
 278546:'震击之种护符',
 18203:'艾斯卡达尔的右爪',
 278304:'二元棱镜',
 278311:'终光之戒',
 279517:'冰霜巨人腰带',
 278318:'坚忍信仰头饰',
 278316:'霜步战靴',
 279040:'守望者的腐化鞋子',
 278390:'猎神者之握',
 279042:'先驱的腐化鞋子',
 278506:'根与星之戒',
 278460:'狂野庭院神像',
 278441:'无梦之空护肩',
 278476:'鳞片树皮',
 278427:'世界之脊巨锤',
 278487:'荒野之神的恩宠',
 279482:'恶性晋升披肩',
 279025:'哨兵的腐化胸甲'
}
const hyjalIds=new Map(Object.entries(hyjalNames).map(([id,name])=>[name,+id]))
export function createItems({$,esc,api,icon}){
 const known=new Map(),requests=new Map()
 const remember=d=>{if(hyjalNames[d.id])d.name=hyjalNames[d.id];known.set(d.id,d);return d}
 const url=id=>'https://www.wowhead.com/forever/cn/item='+id
 const clean=s=>s.trim().replace(/^\[|\]$/g,'').toLowerCase()
 function resolve(value){
   const s=clean(value),m=s.match(/^(?:#|item:|https?:\/\/(?:www\.)?wowhead\.com\/forever\/(?:cn\/)?item=)?(\d{1,7})(?:$|\/|:|\?)/)||s.match(/\|hitem:(\d{1,7}):/)
   if(m)return +m[1]
   if(hyjalIds.has(s))return hyjalIds.get(s)
   const hits=[...known.values()].filter(d=>[d.name,d.title].some(x=>clean(x)===s))
   return hits.length===1?hits[0].id:0
 }
 const idFor=e=>e.itemId||resolve(e.name)
 const pic=d=>'<img alt="" loading="lazy" class="item q'+(d.quality-1)+'" src="/icon/'+d.id+'">'
 function info(d,enchant=''){
  return `<div class="whTitle">${pic(d)}<div><b class="q${d.quality-1}">${esc(d.name)}</b><small>${d.title!==d.name?esc(d.title)+' · ':''}#${d.id}</small></div></div>
  ${enchant?'<div class="geTip">'+esc(enchant)+'</div>':''}
  <div class="whStats">${d.desc.map((s,i)=>'<div class="'+(!i?'amber':/^(装备：|使用|命中率|\()/.test(s)?'green':'')+'">'+esc(s.replace(/(绑定|装备唯一)(?=\S)/g,'$1 · '))+'</div>').join('')}</div>
  <a href="${url(d.id)}" target="_blank" rel="noopener noreferrer">Wowhead · 无限服 ↗</a> <small>${d.stale?'离线缓存 · ':''}${new Date(d.fetched).toLocaleDateString()}</small>`
 }
 const stub='<i class="item unresolved">'+icon('circle-help')+'</i>'
 function cell(id,mode='gear'){
  if(!id)return mode==='gear'?'<span class="muted">空</span>':stub
  const d=known.get(id)
  return `<span class="wh" data-wh="${id}" data-mode="${mode}">${d?label(d,mode):stub+(mode==='gear'?' #'+id:'')}</span>`
 }
 function label(d,mode){return pic(d)+(mode==='gear'?'<b class="q'+(d.quality-1)+'">'+esc(d.name)+'</b>':'')}
 let active=0
 const queue=[]
 function next(){if(active>=3||!queue.length)return;active++;queue.shift()().finally(()=>{active--;next()})}
 function get(id){
   if(known.has(id))return Promise.resolve(known.get(id))
   if(!requests.has(id))requests.set(id,new Promise((ok,fail)=>{
     queue.push(async()=>{try{ok(remember(await api('items/'+id)))}catch(e){fail(e)}finally{requests.delete(id)}});next()
   }))
   return requests.get(id)
 }
 const tip=document.createElement('div');tip.className='hoverItem';tip.hidden=true;document.body.append(tip)
 let hoverTimer,hoverTarget
 function hide(){clearTimeout(hoverTimer);hoverTarget=null;tip.hidden=true}
 document.addEventListener('pointerover',e=>{
  const el=e.target.closest('[data-wh]'),d=known.get(+el?.dataset.wh)
  if(!d||e.pointerType!=='mouse'||$('dialog').open)return hide()
  if(el===hoverTarget)return
  hide();hoverTarget=el
  hoverTimer=setTimeout(()=>{
   if(!el.isConnected||!el.matches(':hover')||$('dialog').open)return
   tip.innerHTML=info(d,el.closest('[data-enchant]')?.dataset.enchant);tip.hidden=false
   const rect=el.getBoundingClientRect()
   tip.style.left=Math.min(innerWidth-tip.offsetWidth-8,rect.right+12)+'px'
   tip.style.top=Math.max(8,Math.min(innerHeight-tip.offsetHeight-8,rect.top))+'px'
  },el.closest('.homeDrops, #homeGear')?500:1000)
 })
 document.addEventListener('pointerout',e=>{if(hoverTarget&&!hoverTarget.contains(e.relatedTarget))hide()})
 document.addEventListener('click',hide);window.addEventListener('scroll',hide,true)
 function hydrate(){
   for(const el of document.querySelectorAll('[data-wh]')){
     const id=+el.dataset.wh
     if(el.querySelector('img')||el.dataset.loading)continue
     el.dataset.loading='1'
     get(id).then(d=>{if(el.isConnected)el.innerHTML=label(d,el.dataset.mode)}).catch(()=>{el.title='暂无无限服资料 · #'+id})
   }
 }
 function connect(form,seed,editable){
   const f=form.elements,card=$('#whCard'),input=f.name
   let seq=0,linked=0
   const show=d=>{
    linked=d.id;f.quality.value=quality[d.quality-1]||f.quality.value
    card.innerHTML=info(d)
   }
   async function lookup(explicit=false){
    const key=++seq,q=input.value.trim(),id=resolve(q)
    linked=0
    if(!q){card.innerHTML='';return}
    if(id){
      card.textContent='正在查询无限服资料…'
      try{const d=await get(id);if(key!==seq)return
       if(editable&&resolve(q)===id&&(/\d/.test(q)||q===d.title))input.value=d.name
       show(d)
      }catch(e){if(key===seq)card.textContent=e.message+' · 可仅保存名称'}
      return
    }
    const hits=[...known.values()].filter(d=>[d.name,d.title].some(t=>clean(t).includes(clean(q))))
    function choices(arr){
     card.innerHTML=arr.length?arr.slice(0,12).map(r=>'<button type="button" class="pick" data-link="'+r.id+'">'+esc(r.name)+' <small>#'+r.id+'</small></button>').join(''):'暂无匹配，请试试物品 ID 或 Wowhead 无限服链接。'
    }
    if(!explicit){if(hits.length&&editable)choices(hits);else card.textContent='尚未关联 Wowhead 物品';return}
    card.textContent='正在搜索 Wowhead…'
    try{const arr=await api('items/search?q='+encodeURIComponent(q));if(key===seq)choices(arr)}
    catch(e){if(key===seq)card.textContent=e.message+'，可改用物品 ID'}
   }
   card.onclick=async e=>{
    const id=+e.target.closest('[data-link]')?.dataset.link
    if(!id||!editable)return
    const key=++seq
    try{const d=await get(id);if(key===seq){input.value=d.name;show(d)}}catch(e){if(key===seq)card.textContent=e.message}
   }
   $('#whSearch').onclick=()=>{clearTimeout(input.timer);lookup(true)}
   input.oninput=()=>{linked=0;seq++;card.innerHTML='';clearTimeout(input.timer);input.timer=setTimeout(()=>lookup(),220)}
   input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();clearTimeout(input.timer);lookup(true)}}
   if(seed.itemId){linked=seed.itemId;get(linked).then(d=>{if(!seq)show(d)}).catch(()=>{card.textContent='暂时无法获取资料 · #'+seed.itemId})}else lookup()
   return ()=>linked||resolve(input.value)
 }
 async function init(){try{(await api('items')).forEach(remember)}catch{}}
 return {init,cell,hydrate,connect,idFor,resolve,known,info,get,url}
}
