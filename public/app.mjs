import {gold,copper,stats,quality,statuses,validate,clock} from './model.mjs'
import {createItems} from './items.mjs'
import {createPlayers} from './players.mjs'
import {predictionDialog,predictionPanel} from './predict-ui.mjs'
import {shareReport} from './share-report.mjs'
import {importRaid} from './raid-log.mjs'
import {reviewSettlement} from './auction-ui.mjs'
import {setupReview} from './review.mjs'
import {setupReplay} from './replay.mjs'
const $=s=>document.querySelector(s), dlg=$('dialog')
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const icon=k=>'<svg class="ico" aria-hidden="true"><use href="/icons.svg#'+k+'"></use></svg>'
const btn=(a,i,label='',cls='',title='')=>`<button type="button" class="${cls}" data-a="${a}" title="${esc(title||label)}" aria-label="${esc(title||label)}">${i?icon(i):''}${label}</button>`
const uid=()=>Array.from(crypto.getRandomValues(new Uint32Array(3)),n=>n.toString(36)).join('-')
const today=()=>new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10)
const now=()=>new Date().toTimeString().slice(0,8)
const opts=(a,v)=>a.map(x=>`<option ${v===x?'selected':''}>${esc(x)}</option>`).join('')
const txt=(key,v='',hint='',other='')=>`<input name="${key}" value="${esc(v)}" placeholder="${esc(hint)}" maxlength="80" ${other}>`
const field=(title,child,cls='')=>`<label class="${cls}"><span>${title}</span>${child}</label>`
const group=(title,html)=>`<div class="group"><h3>${title}</h3>${html}</div>`
const members=['凛冬','晚风听雨','白夜','星落','橘子汽水','月下独酌','破晓','山河','阿木','青鹿','薄荷','小满','夜航','长弓','铁壁','微光','流萤','清风','初雪','大熊']
const demo={guild:'星火公会',raids:[{id:'sample',date:today(),name:'奥妮克希亚的巢穴',members,rows:[
  ...['放血者维斯卡格','死亡召唤者','萨菲隆斗篷','禁锢之戒','龙鳞碎片','上古角石魔典'].map((name,i)=>({id:'l'+i,kind:'loot',name,itemId:[17075,17068,17078,18813,17064,17067][i],quality:'史诗',qty:1,boss:'奥妮克希亚',status:i===3?'待分配':'已分配',person:i===3?'':members[i],time:'21:3'+(9-i)+':00',note:'',file:'',at:0})),
  ...[['公会活动拨款',500,'公会仓库'],['团队药剂',-120,'青鹿'],['材料出售',235,'晚风听雨'],['修理补贴',-65,'凛冬'],['团员捐赠',200,'凛冬']].map(([name,g,person],i)=>({id:'f'+i,scope:i===3||i===4?'both':'guild',kind:g>0?'in':'out',name,amount:Math.abs(g)*10000,person,time:'21:'+ (48-i*6)+':00',note:'',file:'',at:0}))
]}]}
demo.raids[0].fights=['20:55:00','21:26:00'].map((stamp,i)=>({
 id:'pull'+i,boss:'奥妮克希亚',stamp,result:i?'击杀':'未击杀',
 people:[{person:members[0],gear:Array.from({length:19},(_,j)=>({
  0:[252605,61],1:[18205,68],8:[278549,68],10:[18813,68],11:[18403,65],12:[18406,65],
  14:[278550,68],15:[i?17068:17075,70],17:[228165,70]
 }[j]||[0,0]))}]
}))
let book,rev=-1,role,tab='home',rid=localStorage.raid||'',all=false,query='',filter='',busy=false,toastTimer,review
let watch
const token=location.hash.slice(1)||localStorage.key||''
if(location.hash){localStorage.key=token;history.replaceState(null,'',location.pathname+location.search)}
const pageName=()=>new URLSearchParams(location.search).get('page')
const linkedTabs=['history','replay','gear','wcl','loot','players','money','review']
const pageTab=()=>linkedTabs.includes(pageName())?pageName():'home'
const linkedRaid=()=>new URLSearchParams(location.search).get('raid')
tab=pageTab()
if(linkedRaid())rid=linkedRaid()
const sample=()=>!book.raids.length
const source=()=>sample()?demo:book
const raid=()=>source().raids.find(r=>r.id===rid)||source().raids[0]
const can=()=>role!=='view'
const entries=()=> (all?source().raids:[raid()]).flatMap(r=>r.rows.map(e=>({...e,raid:r.name,date:r.date,rid:r.id})))
const nav=[['history','history','活动记录'],['home','layout-dashboard','团队总览'],['loot','swords','装备掉落'],['money','coins','金币流水'],['players','users','团员账本'],['review','clapperboard','复盘导入'],['replay','play','战斗复盘'],['wcl','chart-pie','WCL 跑分']]
function toast(s){if(dlg.open){const err=$('#error');err.textContent=s;err.hidden=false;err.scrollIntoView({block:'nearest'});return}clearTimeout(toastTimer);$('#toast').textContent=s;$('#toast').className='show';toastTimer=setTimeout(()=>$('#toast').className='',4200)}
async function api(path,data,signal){
 const r=await fetch('/api/'+path,{signal,method:data?'POST':'GET',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token,'X-Rev':String(rev)},body:data?JSON.stringify(data):null})
 const b=await r.json()
 if(!r.ok)throw Error(b.error||'访问失败')
 return b
}
async function sync(){
 if(busy||dlg.open||document.hidden&&book)return
 try{
   const last=rev,d=await api('book')
   if(busy||dlg.open||last!==rev)return
   role=d.role;watch=d.watch
   if(d.book){
     const had=!!book
     book=d.book;rev=d.rev
     if(!had||!source().raids.some(r=>r.id===rid)){if(had)review.reset();rid=raid().id}
     const loot=had&&watch?.lastLoot?.rev>last&&book.raids.some(r=>r.id===watch.lastLoot.raid)
     const imported=had&&watch?.last?.rev>last&&book.raids.some(r=>r.id===watch.last.raid)
     const target=imported?watch.last.raid:loot?watch.lastLoot.raid:''
     if(target&&!all&&!['history','review'].includes(tab)&&rid!==target){
      rid=target;localStorage.raid=rid;review.reset()
      const url=new URL(location.href)
      url.searchParams.set('raid',rid);history.replaceState(null,'',url)
     }
     render();if(had)toast(loot?'已同步掉落 · '+(watch.lastLoot.boss||'来源待核对')+' · '+watch.lastLoot.name:imported?'已自动导入 · '+watch.last.boss+' · '+watch.last.outcome:'已同步其他设备的修改')
   }
   paintWatch()
   $('#offline')?.remove()
 }catch(e){
   if(!book)$('#page').innerHTML='<div class="empty">'+esc(e.message)+' · 请确认电脑端服务已开启</div>'
   else if(!$('#offline'))document.body.insertAdjacentHTML('afterbegin','<div id="offline">连接已中断，正在重试 · 请检查电脑服务或重新扫码</div>')
 }
}
async function commit(change,real=false,after=()=>{}){
 if(busy||!can())return
 busy=true
 try{
  const preview=sample()&&!real,copy=structuredClone(preview?demo:book)
  change(copy);validate(copy)
  if(preview)Object.assign(demo,copy)
  else {const d=await api('book',{rev,book:copy});book=copy;rev=d.rev}
  dlg.close();after();render()
  toast(preview?'演示模式 · 仅本页临时保存，请新建活动开始正式记录':'已保存')
  return true
 }catch(e){toast(e.message);return false}finally{busy=false}
}
function go(t){
 const name=linkedTabs.includes(t)?t:'home'
 if(name!==pageTab()||name!=='history'&&linkedRaid()!==rid){
  const url=new URL(location.href)
  url.searchParams.delete('view')
  if(name!=='history')url.searchParams.set('raid',rid)
  else url.searchParams.delete('raid')
  if(name!=='home')url.searchParams.set('page',name)
  else url.searchParams.delete('page')
  history.pushState(null,'',url)
 }
 tab=t;query=filter='';if(['review','replay','gear','wcl'].includes(tab))all=false;render();scrollTo(0,0)
}
window.addEventListener('popstate',()=>{
 dlg.close()
 tab=pageTab()
 if(tab!=='history'){
  all=false
  if(linkedRaid()&&linkedRaid()!==rid){rid=linkedRaid();review?.reset()}
 }
 if(book)go(tab)
})
function choose(id){
 const before=rid
 all=id==='all';if(!all){rid=id;localStorage.raid=id}
 if(before!==rid)review.reset()
 go(tab==='history'||(all&&['review','gear','wcl','replay'].includes(tab))?'home':tab)
}
function render(){
 const r=raid(),d=source()
 const activeTab=tab==='gear'?'players':tab
 $('header').innerHTML=`<div class="wrap bar"><button class="brand" data-a="home"><img src="/crest.svg"><span>MCL<small>(micombatlog)</small></span></button><nav>${nav.map(([k,i,l],index)=>btn(k,i,'<span class="navFull">'+l+'</span><span class="navShort">'+['活动','总览','掉落','流水','团员','导入','复盘','跑分'][index]+'</span>',activeTab===k?'active':'',l)).join('')}</nav><div class="tools">${role==='host'?btn('share','smartphone','<span>手机连接</span>','ghost','手机连接'):''}<i></i>${btn('settings','settings','','ghost','账本设置与导出')}</div></div>`
 const home=tab==='home',archive=tab==='history'
 replay.show(tab==='replay',r)
 if(tab==='replay'){
  review.pause();$('#review').hidden=true
  $('#summary').replaceChildren();$('#page').replaceChildren()
  return
 }
 const heading=archive?'活动记录':all?'全部活动':r.name
 $('#summary').innerHTML=`<div class="hero ${home?'':'compact'}"><div><div class="eyebrow">${icon('shield')}${esc(sample()&&book.guild!=='我的公会'?book.guild:d.guild)}<b>·</b>固定团 ${sample()?'<em>演示数据</em>':''}${!can()?'<em>只读</em>':''}</div>
 <h1>${archive?heading:`<button data-a="switch">${esc(heading)}${icon('chevron-down')}</button>${can()&&!all?btn('editRaid','pencil','','ghost','编辑活动与参团名单'):''}`}</h1>
 <div class="meta">${icon('calendar-days')}${all||archive?d.raids.length+' 场活动':r.date.replaceAll('-','.')}${!all&&!archive?'<i></i>'+icon('users')+(r.members.length?r.members.length+' 人参团':'未录入名单'):''}</div></div>
 <div class="actions">${(home||tab==='loot')&&!all&&role==='host'?btn('raidImport','upload','联合导入日志','primary','导入 CombatLog 和 ChatLog'):''}${home&&can()?btn('report','download','分享战报','glass'):''}${archive?btn('pick/all','archive','全部活动 · 合并统计','glass'):btn('history','history','活动记录','glass')}${can()?btn('new','plus','新建活动',home&&!all?'glass':'primary'):''}</div></div>
 ${!archive&&(home||all)?metrics(stats(entries()),all):''}`
 const pending=r.settlements?.filter(s=>!s.done).length
 if(!all&&pending&&['home','loot','money','players'].includes(tab)){
  $('#summary').insertAdjacentHTML('beforeend',`<div class="settleBanner"><b>拍卖与分金 · ${pending} 项待确认</b><span>尚未计入个人和团队收支</span>${can()?btn('settle','coins','逐项核对','small'):''}</div>`)
 }
 if(home&&role==='host'){
  $('#summary .hero').insertAdjacentHTML('afterend','<div id="combatWatch"></div>')
  paintWatch()
 }
 $('#review').hidden=tab!=='review'
 if(tab!=='review')review.pause()
 if(archive){renderHistory(d.raids);return}
 if(tab==='gear'){players.renderGear();return}
 if(tab==='wcl'){$('#page').innerHTML=predictionPanel(r,{esc,can,btn,icon});return}
 if(tab==='players'){players.render();return}
 if(home&&!all&&r.fights?.length){
  $('#summary .meta').insertAdjacentHTML('beforeend','<i></i>'+btn('jumpGear','shield','全团初始装备','gearJump'))
 }
 $('#page').innerHTML=home?`<div class="grid">${panel('loot')}${panel('money')}</div>${!all&&r.fights?.length?'<div id="homeGear"></div>':''}`:tab==='review'?'':panel(tab,true)
 items.hydrate()
 if($('#homeGear'))players.renderGear($('#homeGear'))
 if(tab==='review')review.refresh()
 else if(!home){$('#q').value=query;$('#q').oninput=e=>{query=e.target.value;list()};$('#filter').onchange=e=>{filter=e.target.value;list()};list()}
}
function metrics(t,combined){
 const cards=[['chest','装备掉落',t.loot,'件','purple'],['arrow-down-left','金币收入',gold(t.in),'G','green'],
  ['arrow-up-right','金币支出',gold(t.out),'G','red'],['wallet',combined?'累计结余':'本次结余',gold(t.net),'G','amber']]
 return '<div class="metrics">'+cards.map(([i,l,n,u,c])=>`<div class="metric ${c}"><span class="symbol">${icon(i)}</span><div><small>${l}</small><strong>${n}<sub>${u}</sub></strong></div></div>`).join('')+'</div>'
}
function renderHistory(raids){
 const sorted=raids.slice().sort((a,b)=>b.date.localeCompare(a.date))
 const months=[...new Set(sorted.map(r=>r.date.slice(0,7)))]
 if(!months.includes(filter))filter=''
 $('#page').innerHTML=`<div id="historyMetrics"></div>
 <section class="panel archive">
  <div class="filters">
   <div>${icon('search')}<input type="search" id="raidSearch" aria-label="搜索活动、日期或团员" placeholder="搜索活动、日期或团员" value="${esc(query)}"></div>
   <select id="raidMonth" aria-label="活动月份"><option value="">全部月份</option>${opts(months,filter)}</select>
   <small id="raidCount" role="status"></small>
  </div>
  <div id="raidList"></div>
 </section>`
 function update(){
  const term=query.trim().toLowerCase()
  const matches=sorted.filter(r=>r.date.startsWith(filter)&&(!term||[r.name,r.date,...r.members].some(s=>s.toLowerCase().includes(term))))
  $('#historyMetrics').innerHTML=metrics(stats(matches.flatMap(r=>r.rows)),true)
  $('#raidCount').textContent='共 '+matches.length+' 场'
  $('#raidList').innerHTML=matches.length?
   `<div class="raidLine raidLabels"><span>活动日期</span><span>活动名称</span><span>装备掉落</span><span>公会收入</span><span>公会支出</span><span>结余</span></div>`+
   matches.map(r=>{
    const t=stats(r.rows)
    const money=(label,n,color)=>`<span class="${color}"><small>${label}</small>${gold(n)} G</span>`
    return `<button class="raidLine" data-a="pick/${r.id}">
     <time datetime="${r.date}">${r.date.replaceAll('-','.')}</time>
     <span class="raidTitle"><b>${esc(r.name)}</b><small>${icon('users')}${r.members.length?r.members.length+' 人参团':'未录入名单'}</small></span>
     <span class="raidLoot">${icon('chest')}${t.loot} 件${t.pending?`<small class="amber">${t.pending} 件待分配</small>`:''}</span>
     ${money('收入',t.in,'green')}${money('支出',t.out,'red')}${money('结余',t.net,t.net<0?'red':'amber')}
     ${icon('chevron-right')}
    </button>`
   }).join(''):
   `<div class="empty">${icon('search')}没有匹配的活动${btn('history','rotate-ccw','清除筛选','glass')}</div>`
 }
 $('#raidSearch').oninput=e=>{query=e.target.value;update()}
 $('#raidMonth').onchange=e=>{filter=e.target.value;update()}
 update()
}
function panel(k,full=false){
 const loot=k==='loot',title=loot?'装备掉落':'金币流水',rows=entries().filter(e=>(e.kind==='loot')===loot&&(full||e.scope!=='personal'))
 const tools=can()&&!all?btn(loot?'addloot':'addmoney','plus',loot?'记掉落':'记收支','small'):''
 return `<section class="panel ${k}"><div class="panelhead"><h2>${icon(loot?'swords':'coins')}${title}<span class="count">${rows.length}</span></h2><div class="actions">${full?btn('csv','download','','ghost','导出筛选结果'):''}${tools}</div></div>
 ${full?`<div class="filters"><div>${icon('search')}<input id="q" placeholder="搜索${loot?'装备、首领、成员':'项目、经手人'}或备注"></div><select id="filter"><option value="">全部${loot?'状态':'类型'}</option>${opts(loot?statuses:['收入','支出'],filter)}</select></div><div id="results"></div>`:(loot?'<div class="homeDrops">'+table(k,rows,false)+'</div>':table(k,rows.slice(0,5),false))+`<button class="more" data-a="${k}">查看全部${title}${icon('chevron-right')}</button>`}</section>`
}
function filtered(){
 return entries().filter(e=>(tab==='loot')===(e.kind==='loot')&&(!filter||filter===(e.status||(e.kind==='in'?'收入':'支出')))&&[e.name,e.person,e.boss,e.note,e.raid,e.date,e.itemId].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
}
function list(){
 const rows=filtered(),t=stats(rows)
 $('#results').innerHTML=`<div class="totals">共 ${rows.length} 条　${tab==='loot'?t.loot+' 件装备　待分配 '+t.pending+' 件':'公会收入 '+gold(t.in)+' G　公会支出 '+gold(t.out)+' G　结余 '+gold(t.net)+' G'}</div>`+table(tab,rows,true);items.hydrate()
}
function table(k,rows,full){
 const loot=k==='loot'
 if(!rows.length)return `<div class="empty">${icon(loot?'chest':'coins')}${filter||query?'没有匹配的记录':'暂无记录'}${!all&&can()?btn('review','clapperboard','从复盘导入','ghost'):''}</div>`
 return `<div class="${full?'full ':''}${k}List">${loot?'<div class="row labels"><span>装备名称</span><span>掉落首领</span><span>获得者</span><span>状态</span><span></span></div>':''}${rows.map(e=>{
 const detail=full||all?[all?e.date+' '+e.raid:'',full?e.time:'',full?e.note:'',full&&e.file?'录像 '+clock(e.at):''].filter(Boolean).map(esc).join(' · '):''
 const action='row/'+e.rid+'/'+e.id
 return `<button class="row" data-a="${action}">${loot?`
 <div class="name">${items.cell(items.idFor(e),"icon")}<div><b class="q${quality.indexOf(e.quality)}">${esc(e.name)}${e.qty>1?' ×'+e.qty:''}</b>${items.idFor(e)?'<small class="ilvl">'+(items.known.get(items.idFor(e))?.level?'物品等级 '+items.known.get(items.idFor(e)).level+' · ':'')+'#'+items.idFor(e)+'</small>':'<small>未关联物品</small>'}<small class="mobile">${esc(e.boss||'未知首领')} · ${esc(e.person||'未指定')}</small>${detail?'<small>'+detail+'</small>':''}</div></div>
 <span class="wide">${esc(e.boss||'—')}</span><span class="wide">${esc(e.person||'—')}</span><span><em class="status s${statuses.indexOf(e.status)}">${e.status}</em></span>`:`
 <span class="symbol ${e.kind==='in'?'green':'red'}">${icon(e.kind==='in'?'arrow-down-left':'arrow-up-right')}</span><div><b>${esc(e.name)}</b><small>${e.scope==='personal'?'个人 · ':e.scope==='both'?'公会往来 · ':''}${esc(e.person||'公会')} · ${esc(e.time.slice(0,5))} ${detail?'<br>'+detail:''}</small></div><strong class="${e.kind==='in'?'green':'red'}">${e.kind==='in'?'+':'−'}${gold(e.amount)} <sub>G</sub></strong>`}${icon('chevron-right')}</button>`
 }).join('')}</div>`
}
function modal(title,body,submit,save='保存',extra=''){
 dlg.innerHTML=`<form><div class="panelhead"><h2>${title}</h2>${btn('close','x','','ghost','关闭')}</div><div class="body">${body}<p id="error" class="red" role="alert" hidden></p></div>${submit?`<div class="foot">${extra}${btn('close','','取消','glass')}<button type="submit" class="primary">${save}</button></div>`:''}</form>`
 dlg.querySelector('form').onsubmit=async e=>{e.preventDefault();if(!submit)return;try{const d=Object.fromEntries(new FormData(e.target));for(const k in d)if(typeof d[k]==='string')d[k]=d[k].trim();await submit(d)}catch(err){toast(err.message)}}
 dlg.showModal()
}
function activity(edit){
 const r=raid(),id=edit?r.id:uid()
 modal(edit?'编辑活动':'新建活动',`<div class="fields">
 ${field('公会名称',txt('guild',!edit&&sample()?book.guild:source().guild,'','required'))}
 ${field('活动日期',txt('date',edit?r.date:today(),'','type="date" required'))}
 ${field('团本 / 活动名称',txt('name',edit?r.name:'','选择或输入团本','list="raids" required')+'<datalist id="raids">'+opts(['深穴','海加尔峰','奥妮克希亚的巢穴'])+'</datalist>','span')}
 ${field('参团名单 · 用空格、换行或逗号分隔','<textarea rows="5" name="names" placeholder="可稍后填写">'+esc(edit||!sample()?r.members.join('\n'):'')+'</textarea>','span')}
 </div><p>${edit?'公会名称对整个账本生效。':sample()?'创建后自动移除演示数据。':'已沿用当前参团名单，可按本场实际情况调整。'}</p>`,d=>commit(x=>{
  x.guild=d.guild
  const item={...edit?r:{},id,date:d.date,name:d.name,members:[...new Set(d.names.split(/[\r\n,，、;；]+/).flatMap(s=>r.members.includes(s.trim())?[s.trim()]:s.split(/\s+/)).filter(Boolean))],rows:edit?r.rows:[]}
  if(edit)x.raids[x.raids.findIndex(q=>q.id===id)]=item;else x.raids.unshift(item)
  x.raids.sort((a,b)=>b.date.localeCompare(a.date))
 },!edit,()=>{choose(id);if(!edit)go('home')}),edit?'保存':'创建活动',edit&&!sample()?btn('deleteRaid','trash-2','删除','danger'):'')
}
function switcher(){
 const d=source()
 modal('活动记录',`<div class="stack">${btn('pick/all','archive','全部活动 · 合并统计','glass')}${d.raids.map(r=>{const t=stats(r.rows);return `<button type="button" data-a="pick/${r.id}" class="pick ${!all&&r.id===rid?'selected':''}"><div><b>${esc(r.name)}</b><small>${r.date} · ${r.members.length} 人 · ${t.loot} 件</small></div><span>${gold(t.net)} G</span>${icon('chevron-right')}</button>`}).join('')}${can()?btn('new','plus','新建活动','primary'):''}</div>`)
}
function entry(kind,seed={},target=raid().id,done=()=>{}){
 const r=source().raids.find(a=>a.id===target),loot=kind==='loot',edit=!!seed.id
 if(!r)return toast('活动已被删除')
 const at=seed.at||0,file=seed.file||''
 let link=()=>0
 modal((can()?edit?'编辑':'新增':'查看')+(loot?'装备掉落':'金币流水'),`
 ${sample()?'<p class="warn">当前为临时演示。正式记账请先新建活动。</p>':''}
  ${seed.evidence?'<p class="warn">识别依据 · '+esc(seed.evidence)+'<br>'+(seed.time?'':'画面未显示时钟，默认使用录入时间。')+'</p>':''}
 <div class="fields">
 ${loot?
 field('装备名称 / 物品 ID','<div class="lookup">'+txt('name',seed.name,'名称、ID 或 Wowhead 链接','required autocomplete="off"')+'<button type="button" id="whSearch" class="small" '+(!can()?'hidden':'')+'>查 Wowhead</button></div>','span')+'<div id="whCard" class="span"></div>'+
 field('品质','<select name="quality">'+opts(quality,seed.quality||'史诗')+'</select>')+
 field('数量',txt('qty',seed.qty||1,'','type="number" min="1" max="9999" required'))+
 field('掉落首领',txt('boss',seed.boss??(r.rows.find(e=>e.boss)?.boss||''),'可选','list="bosses"')+'<datalist id="bosses">'+opts([...new Set(r.rows.map(e=>e.boss).filter(Boolean))])+'</datalist>')+
 field('分配状态','<select name="status">'+opts(statuses,seed.status||(seed.person?'已分配':'待分配'))+'</select>'):
 field('收支归属','<select name="scope" required>'+ (seed.scope==='unknown'?'<option value="">请核对收支归属</option>':'')+[['guild','只记公会 · 经手人不计收支'],['both','公会与成员往来 · 双方同时记账'],['personal','只记个人 · 不影响公会结余']].map(([k,l])=>'<option value="'+k+'" '+(seed.scope===k?'selected':'')+'>'+l+'</option>').join('')+'</select><p id="scopeHelp"></p>','span')+
 field('类型','<select name="kind"><option value="in">收入</option><option value="out" '+(kind==='out'?'selected':'')+'>支出</option></select>')+
 field('金币金额（G）',txt('amount',seed.amount?gold(seed.amount,false):'','如 12.3506','inputmode="decimal" required'))+
 field('收支项目',txt('name',seed.name,'如 团队药剂','list="categories" required')+'<datalist id="categories">'+opts(['团员捐赠','材料出售','公会拨款','团队药剂','装备修理','补贴','其他'])+'</datalist>','span')}
 ${field(loot?'获得者':'经手人',txt('person',seed.person,'输入或选择成员','list="members"')+'<datalist id="members">'+opts(r.members)+'</datalist>')}
 ${field('时间',txt('time',seed.time?seed.time.padStart(8,'0'):now(),'','type="time" step="1" required'))}
 ${field('备注','<textarea name="note" rows="2" maxlength="300">'+esc(seed.note)+'</textarea>','span')}
 </div>
 ${file?'<div class="source">'+btn('jump','video',esc(file)+' · '+clock(at),'ghost','定位录像')+'</div>':''}
 `,can()?d=>{
   if(!loot&&d.scope!=='guild'&&!d.person)throw Error('请选择或填写团员')
   if(loot&&d.status==='已分配'&&!d.person)throw Error('请填写获得者')
   const itemId=loot?link():0
   const resolved=items.known.get(itemId)
   if(itemId&&resolved){d.name=resolved.name;d.quality=quality[resolved.quality-1]||d.quality}
   const row={...seed.sourceKey?{sourceKey:seed.sourceKey}:{},...d,...itemId?{itemId}:{},id:seed.id||uid(),at,file,...loot?{kind,qty:Number(d.qty)}:{amount:copper(d.amount)}}
   return commit(x=>{const rows=x.raids.find(a=>a.id===target).rows;if(edit)rows[rows.findIndex(e=>e.id===seed.id)]=row;else rows.unshift(row)},false,done)
 }:null,'保存记录',edit?btn('delete','trash-2','删除','danger'):'')
 if(!can())dlg.querySelectorAll('input,select,textarea').forEach(e=>e.disabled=true)
 const f=dlg.querySelector('form').elements
 if(loot)link=items.connect(dlg.querySelector('form'),seed,can())
 else{
   const update=()=>{
    const both=f.scope.value==='both',personal=f.scope.value==='personal'
    f.person.previousElementSibling.textContent=both?'往来团员':personal?'团员':'经手人'
    $('#scopeHelp').textContent=both?(f.kind.value==='in'?'公会收入，团员支出':'公会支出，团员收入'):personal?'下方类型从团员角度填写。':'下方类型从公会角度填写。'
   }
   f.scope.onchange=f.kind.onchange=update;update()
 }
 if(loot)f.person.onchange=()=>{if(f.person.value&&f.status.value==='待分配')f.status.value='已分配'}
 if(file)dlg.querySelector('[data-a=jump]').onclick=()=>{dlg.close();choose(target);go('review');review.jump(file,at)}
 if(edit&&can())dlg.querySelector('[data-a=delete]').onclick=()=>{if(confirm('删除该记录？'))commit(x=>{const r=x.raids.find(a=>a.id===target);r.rows=r.rows.filter(e=>e.id!==seed.id)})}
}
function download(name,content,type){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([content],{type}));a.download=name;a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
function csv(rows){
 const data=[['日期','活动','时间','类别','名称','首领','数量','品质','状态','获得者/经手人','金额(G)','备注','录像文件','秒数','Wowhead ID','收支归属'],...rows.map(e=>[e.date,e.raid,e.time,e.kind==='loot'?'装备':e.kind==='in'?'收入':'支出',e.name,e.boss,e.qty,e.quality,e.status,e.person,e.amount?gold(e.amount,false):'',e.note,e.file,e.file?e.at:'',e.itemId||'',e.kind==='loot'?'':e.scope==='personal'?'个人':e.scope==='both'?'公会与成员往来':'公会'])]
 exportRows(data)
}
function exportRows(data){
 download('MCL-'+today()+'.csv','\ufeff'+data.map(row=>row.map(x=>'"'+String(x??'').replace(/^(?=\s*[=+@-])/,"'").replaceAll('"','""')+'"').join(',')).join('\r\n'),'text/csv;charset=utf-8')
}
function paintWatch(){
 const box=$('#combatWatch')
 if(!box||!watch)return
 const {enabled,error,message,file,last,chatFile,lootCount}=watch
 const chat=chatFile?'已发现聊天日志 · 掉落 '+lootCount+' 件':'等待 WoWChatLog · 插件进团本自动开启，或手动 /chatlog'
 const detail=enabled?(error||[message,file,chat,last&&('上次导入 · '+last.boss+' · '+last.outcome)].filter(Boolean).join('　')):'监听战斗和聊天日志，自动更新活动、掉落与复盘'
 const html=`<b class="${error?'red':enabled?'green':''}"><i></i>${enabled?'监听中':'自动监听'}</b><span>${esc(detail)}</span>${btn('watch','settings',enabled?'监听设置':'开启监听','small')}`
 if(box.innerHTML!==html)box.innerHTML=html
}
async function watchSettings(){
 watch=await api('watch')
 const {enabled,dir,target,message,file,last,count,chatFile,lootCount,lastLoot}=watch
 const missing=target&&!book.raids.some(r=>r.id===target)
 modal('自动监听战斗与聊天日志',`<div class="watchForm">
  <p class="${watch.error?'red':''}">${esc(message)}${enabled&&file?' · '+esc(file):''}</p>
  ${enabled?`<p>${chatFile?esc(chatFile)+' · 自动记录 '+lootCount+' 件掉落':'等待 WoWChatLog.txt · 尚未发现聊天日志'}${lastLoot?'<br>最近掉落 · '+esc(lastLoot.boss||'来源待核对')+' · '+esc(lastLoot.name):''}</p>`:''}
  ${last?`<p>已导入 ${count} 场 · 最近一次为 ${esc(last.name)} / ${esc(last.boss)} · ${esc(last.outcome)}</p>`:''}
  <label>本机日志文件夹<input name="dir" required value="${esc(dir)}" placeholder="D:\\World of Warcraft\\_forever_\\Logs" autocomplete="off"></label>
  <label>关联活动<select name="target"><option value="">自动匹配 · 按开战日期和副本归档</option>${book.raids.map(r=>`<option value="${r.id}" ${target===r.id?'selected':''}>${r.date} · ${esc(r.name)}</option>`).join('')}</select></label>
  ${missing?'<p class="red">原活动已删除，请重新选择。</p>':''}
  <p>启用 MCL 游戏插件后，进团本自动开启两份日志，离本自动停止。输入 /rll 查看状态。未安装插件时，请开启高级战斗日志，再用 /combatlog 和 /chatlog 开始记录。已开启时请勿重复输入。</p>
  <p>首次开启监听或更换目录会跳过旧记录。指定活动后，后续战斗持续归入该活动。</p>
  <p>请先取得团员许可。仅在本机识别拾取消息和团长清单，不保存普通聊天。击杀附近的装备自动关联首领，拾取人记入备注，归属默认为待分配。</p>
 </div>`,async d=>{
  watch=await api('watch',{enabled:true,dir:d.dir.replace(/^"|"$/g,''),target:d.target})
  dlg.close();paintWatch();toast('已开启自动监听')
 },enabled?'保存设置':'开启监听',enabled?btn('watchStop','x','停止监听','danger'):'')
}
function settings(){
 modal('账本设置',`<p>${sample()?'演示账目仅在本页有效，新建活动后开始正式记账。':'数据保存在开服电脑的 data 目录。使用桌面版时，可右键托盘图标打开数据目录。'} 1 G = 100 银 = 10,000 铜。</p>
 ${group('导出与备份','<div class="stack">'+(can()?btn('report','download','分享离线战报','small'):'')+btn('allcsv','download','导出全部明细 CSV','glass')+(!sample()?btn('backup','archive','备份账本 JSON（不含回放本体）','glass'):'')+(role==='host'?'<label class="file">'+icon('upload')+' 从 JSON 恢复账本<input id="restore" type="file" accept=".json"></label>':'')+'</div>')}
 ${group('关于 MCL(micombatlog)','<p>用于固定团内部复盘与公会记账。请先取得相关成员许可。仅在发起识别时向电脑上的 Codex 发送选定画面或文字，由登录的 ChatGPT 账号模型处理。保存账目时包含关联的录像文件名和时间点。请勿公开含其他玩家信息的备份或访问链接。</p>')}
 ${role==='host'?btn('watch','settings','自动监听战斗与聊天日志','glass')+btn('shutdown','x','停止本机服务','danger'):''}`)
 if($('#restore'))$('#restore').onchange=async e=>{
  try{const file=e.target.files[0];if(!file)return
   const data=JSON.parse(await file.text());validate(data)
   if(confirm('恢复 '+data.raids.length+' 场活动？这会替换现有账本，请先备份。'))await commit(x=>{x.guild=data.guild;x.raids=data.raids},true,()=>{review.reset();choose(raid().id);go('home')})
  }catch{toast('无法读取此账本，请选择有效的 JSON 备份')}
 }
}
async function share(action='info',access='view'){
 const d=await api('share',{action,address:$('#ip')?.value,access})
 modal('手机连接',`<p>电脑和手机需连接同一可信局域网。仅在需要时开启，关闭共享或重启服务将使此前二维码失效。</p>
 ${d.addresses.length?field('电脑局域网地址','<select id="ip">'+opts(d.addresses,d.active)+'</select>'):'<p>没有找到局域网地址，请先连接 Wi-Fi 或网线。</p>'}
 <div class="actions share">${d.addresses.length?btn('viewQR','smartphone','只读二维码','primary')+btn('editQR','pencil','编辑二维码','glass')+btn('modelQR','scan-text','编辑并可用模型','glass'):''}</div>
 ${d.url?`<div class="qr"><img alt="手机访问二维码" src="${d.qr}"><b>${access==='view'?'只读访问':access==='model'?'可编辑、删除并消耗账号额度 · 仅限本人':'可编辑及删除 · 仅限可信成员'}</b><input readonly value="${d.url}"></div>`:''}
 ${d.active?'<p>共享中 · '+d.active+' · HTTP 明文连接</p>'+btn('stop','x','关闭全部共享','danger'):''}`)
}
document.addEventListener('click',async ev=>{
 const a=ev.target.closest('[data-a]')?.dataset.a
 if(!a||!book||busy)return
 const [k,id,row]=a.split('/')
 try{
 if(nav.some(([t])=>t===a))go(a)
 else if(k==='gear'&&!all)go('gear')
 else if(k==='jumpGear'){$('#gearStart').click();$('#homeGear').scrollIntoView({block:'start'})}
 else if(k==='close')dlg.close()
 else if(k==='switch')switcher()
 else if(k==='pick'){dlg.close();choose(id)}
 else if(k==='new'||k==='editRaid')activity(k==='editRaid')
 else if(k==='deleteRaid'&&confirm('删除整场活动和所有关联记录？删除后只能用备份恢复。'))commit(x=>x.raids=x.raids.filter(r=>r.id!==raid().id),true,()=>{choose(raid().id);go('home')})
 else if(k==='addloot'||k==='addmoney')entry(k==='addloot'?'loot':'in')
 else if(k==='settle'&&can()&&!all)reviewSettlement({$,raid,modal,esc,commit,uid})
 else if(k==='row'){const item=source().raids.find(r=>r.id===id).rows.find(e=>e.id===row);entry(item.kind,item,id)}
 else if(k==='predict'&&can()&&!all)predictionDialog({$,esc,raid,modal,api,toast,commit,kill:id,host:role==='host',items})
 else if(k==='removePrediction'&&can()&&!all&&confirm('删除本次预测？'))commit(x=>x.raids.find(r=>r.id===raid().id).projections.splice(+id,1))
 else if(k==='report'&&can())shareReport({$,esc,modal,toast,book:source(),demo:sample(),selected:all?null:raid().id,rev,token})
 else if((k==='raidImport'||k==='gearImport')&&role==='host')importRaid({$,esc,raid,book,modal,commit,choose:id=>{choose(id);if(tab!=='home')go('home')},uid,toast,items})
 else if(k==='gearImport')toast('请在开服电脑的团队总览导入战斗日志')
 else if(k==='watch'&&role==='host')await watchSettings()
 else if(k==='watchStop'&&role==='host'){
  watch=await api('watch',{enabled:false})
  dlg.close();paintWatch();toast('已停止自动监听')
 }
 else if(k==='settings')settings()
 else if(k==='shutdown'&&confirm('将断开所有设备。请先确认没有正在进行的识别或未保存的修改。停止服务？')){
   await api('stop',{stop:true});busy=true;dlg.close()
   document.body.innerHTML='<main><div class="empty">服务已停止。请重新启动 MCL。</div></main>'
 }
 else if(k==='share')await share()
 else if(k==='viewQR'||k==='editQR')await share('start',k==='viewQR'?'view':'edit')
 else if(k==='modelQR'&&confirm('这个二维码允许编辑账本并调用你的 ChatGPT 账号模型，会消耗额度。仅供本人使用，继续吗？'))await share('start','model')
 else if(k==='stop')await share('stop')
 else if(k==='csv')csv(filtered())
 else if(k==='allcsv')csv(source().raids.flatMap(r=>r.rows.map(e=>({...e,date:r.date,raid:r.name}))))
 else if(k==='backup')download('MCL-'+today()+'.json',JSON.stringify(book,null,2),'application/json')
 }catch(e){toast(e.message)}
})
const items=createItems({$,esc,api,icon})
const replay=setupReplay({icon,esc,api})
const players=createPlayers({$,esc,icon,btn,raid,raids:()=>all?source().raids:[raid()],all:()=>all,can,model:()=>['host','model'].includes(role),commit,uid,api,modal,toast,entry,items,exportRows})
players.setup()
await items.init()
review=setupReview({$,icon,btn,esc,toast,entry,raid,can,sample,model:()=>['host','model'].includes(role),infer:(data,signal)=>api('recognize',data,signal)})
await sync()
setInterval(sync,5000)
document.addEventListener('visibilitychange',sync)

