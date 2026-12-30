import {setupStats,setupConsumables} from './replay-stats.mjs'
import {unpack} from './raid-log.mjs'
import {indexAt,stateAt} from './replay-log.mjs'
import {mapFor,project,drawFloor,overview} from './replay-maps.mjs'
import {setupMechanics} from './replay-mechanics.mjs'
import {setupReport} from './replay-report-ui.mjs'

const clock=t=>[Math.floor(t/60000),Math.floor(t/1000)%60].map(n=>String(n).padStart(2,'0')).join(':')
const limit=(n,min,max)=>Math.min(max,Math.max(min,n))
const colors=['#6fdad3','#8bbcff','#c5a1ff','#a7d78b','#e4a7df']
const classes={
 warrior:['战士','#c79c6e'],paladin:['圣骑士','#f58cba'],mage:['法师','#69ccf0'],
 hunter:['猎人','#abd473'],priest:['牧师','#ffffff'],shaman:['萨满祭司','#589eff'],
 rogue:['潜行者','#fff569'],druid:['德鲁伊','#ff9238'],warlock:['术士','#ac99ef']
}
export function setupReplay({icon,esc,api}){
 const images=new Map()
 const root=document.querySelector('#replay'), $=id=>root.querySelector('#rp'+id)
 root.innerHTML=`<div class="rpHeading">
  <div><h1>战斗复盘</h1><small id="rpFileInfo">在本机解析 WoWCombatLog，不上传日志，不写入账本</small></div>
  <div class="actions"><button class="glass" data-a="switch">切换活动</button><button class="glass" id="rpPick">临时预览</button><button class="primary" data-a="home">团队总览</button></div>
  <input type="file" hidden id="rpFile" accept=".txt,.log,text/plain">
 </div>
 <div id="rpStatus" role="status" hidden></div>
 <button id="rpDrop" class="panel">
  <span class="rpOrbit">${icon('play')}</span>
  <b>拖入战斗日志，或点击选择文件</b>
  <span>选择包含首领战的 UTF-8 文件（.txt / .log）</span>
  <small>全团站位与移动轨迹　·　血量变化　·　技能与死亡时间线</small>
 </button>
 <div id="rpStudio" hidden>
  <div class="rpSelect">
   <label>首领<select id="rpBoss"></select></label>
   <label>战斗场次<select id="rpPull"></select></label>
   <button id="rpClear" class="ghost">${icon('x')}清除日志</button>
  </div>
  <div id="rpView" hidden>
   <div class="rpLayout">
    <section class="panel rpTeam"><div class="rpHead"><h2>${icon('users')}团队血量</h2><small id="rpSize"></small></div><div id="rpRoster"></div></section>
    <section class="panel rpField">
     <div class="rpHead"><h2>战斗站位</h2><div class="rpOptions">
      <label><input type="checkbox" id="rpBackground" checked>地图</label>
      <label><input type="checkbox" id="rpNames" checked>名字</label>
      <label><input type="checkbox" id="rpTrails" checked>轨迹</label>
      <select id="rpZoom" aria-label="地图缩放"><option value="0" id="rpWhole">整层</option><option value="1" selected>战区</option><option value="1.5">1.5×</option><option value="2">2×</option><option value="4">4×</option></select>
     </div></div>
     <div id="rpMechanics" class="rpOptions" hidden></div>
     <div class="rpMap">
      <canvas id="rpCanvas" aria-label="战斗站位、移动轨迹与首领机制"></canvas>
      <div id="rpHint"></div>
      <div id="rpMapLabel"></div>
      <button id="rpMini" hidden aria-label="查看整层地图"><canvas width="324" height="216"></canvas><span>整层 ↗</span></button>
     </div>
     <div id="rpMechanicTime" hidden></div>
     <div id="rpInspect"></div>
     <div class="rpTransport">
      <div id="rpTrack"><div id="rpPins"></div><input id="rpSeek" aria-label="回放进度" type="range" step="1" min="0"></div>
      <div class="rpControls">
       <button id="rpBack" title="后退 5 秒" aria-label="后退 5 秒">${icon('skip-back')}</button>
       <button class="primary" id="rpPlay">播放</button>
       <button id="rpNext" title="前进 5 秒" aria-label="前进 5 秒">${icon('skip-forward')}</button>
       <span id="rpTime"></span>
       <select aria-label="播放倍速" id="rpSpeed">${[.25,.5,1,2,4,8].map(v=>`<option value="${v}" ${v===1?'selected':''}>${v}×</option>`).join('')}</select>
      </div>
     </div>
    </section>
    <section class="panel rpLog">
     <div class="rpTabs"><button id="rpCasts">技能</button><button id="rpDeaths">死亡</button></div>
     <div id="rpFilter"><select id="rpActor" aria-label="技能来源"></select><input type="search" id="rpSearch" placeholder="搜索技能或角色" aria-label="搜索技能或角色"></div>
     <div id="rpEvents"></div>
    </section>
   </div>
   <section id="rpEffects" class="panel" hidden></section>
   <section id="rpReport" class="panel rr"></section>
   <div id="rpStats"></div>
   <section id="rpConsumables" class="panel"></section>
   <p class="rpNote">选择团员可跟踪位置和技能，点击事件可跳转。◆ 主要敌人　半透明图标为旧坐标　<span class="red">× 死亡</span>　红色刻度为死亡时间。</p>
   <p>职业由本场施法推断，无法识别时显示圆点。悬停 1 秒可查看死亡明细或技能说明。图标与技能资料来自 Wowhead，未缓存的技能会按 ID 联网查询。</p>
   <p id="rpMapNote"></p>
   <p>地图机制按日志回放。倒计时指向下一次记录、施法完成、打断或效果移除，点击技能可跳转。虚线连接施法者和目标，青色实线表示吸引或凝视。仅为已配置的技能绘制范围，扇形按施放朝向或目标方向示意，约值来自技能说明。</p>
   <p>站位按短间隔插值，超过 5 秒未更新的位置隐藏。血量取最近一次记录，~ 表示超过 5 秒未更新。主要敌人按名称或最大血量估计。</p>
  </div>
 </div>`
 const stats=setupStats($('Stats'),{esc,clock,seek,select,classes,spellIcon,fillIcon,scheduleSpell,hideSpell,effects:$('Effects')})
 const consumables=setupConsumables($('Consumables'),{esc,clock,seek,classes})
 const mechanics=setupMechanics($('Mechanics'),$('MechanicTime'),{draw,seek,spellIcon,fillIcon,scheduleSpell,hideSpell})
 const report=setupReport($('Report'),{esc,clock,classes,seek,select,spellIcon,fillIcon,scheduleSpell,hideSpell,
  changePull(p){$('Pull').value=String(pulls.indexOf(p));choosePull()}})
 let linked='',request=0,file,pulls=[],worker,pull,data,units=[],lookup,chosen=null,mode='casts',events=[],active=-1
 let t=0,frame=0,last=0,boxes=[],bounds,roster=[]
 let floor,texture,mapState='',lastMini=''
 const floors=new Map(),mini=$('Mini').querySelector('canvas')
 function loadFloor(){
  const map=floor=mapFor(pull,bounds)
  texture=null;lastMini=''
  mapState=map?'正在载入地图':'暂无对应楼层图'
  $('Background').disabled=true
  $('Whole').disabled=true
  $('Mini').hidden=true
  $('MapLabel').textContent=''
  $('MapNote').textContent=''
  if(!map)return
  const ready=img=>{
   if(map!==floor)return
   if(img&&img.naturalWidth>=map.width&&img.naturalHeight>=map.height){
    texture=img
    $('Background').disabled=false
    $('MapNote').textContent=map.name+' · 底图来自 '+map.source+'，按日志坐标近似校准。点击缩略图查看整层，放大后可跟随选中的团员。'
   }else{
    mapState='底图不可用'
    $('MapNote').textContent=map.name+' · '+(map.source==='荔枝百科'?'需要在日志目录对应的游戏中安装荔枝百科地图模块（Lycheepedia_Map）。':'请检查 Wowhead 楼层图文件。')
   }
   draw()
  }
  if(floors.has(map.url))return ready(floors.get(map.url))
  const img=new Image()
  img.onload=()=>{floors.set(map.url,img);ready(img)}
  img.onerror=()=>ready(null)
  img.src=map.url
 }
 function status(text,error=false){
  $('Status').hidden=!text;$('Status').textContent=text;$('Status').classList.toggle('red',error)
 }
 function reset(){
  request++;closeDetail();stats.clear();consumables.clear()
  pause();worker?.terminate();worker=null
  mechanics.clear();report.clear();cancelCompare?.()
  file=pull=data=lookup=null;pulls=[];units=[];events=[];boxes=[];roster=[]
  for(const id of ['Events','Roster','Pins','Boss','Pull','Actor'])$(id).replaceChildren()
  $('Studio').hidden=$('View').hidden=true;$('Drop').hidden=false
  $('FileInfo').textContent='在本机解析 WoWCombatLog，不上传日志，不写入账本'
  $('Canvas').width=1;$('Inspect').textContent='';status('')
 }
 function run(job,done){
  worker?.terminate()
  const w=worker=new Worker(new URL('./replay-log.mjs',import.meta.url),{type:'module'})
  const fail=message=>{
   if(worker!==w)return
   w.terminate();if(!pulls.length)reset()
   status(message,true)
  }
  w.onerror=()=>fail('解析失败，请检查文件格式，或刷新后重试')
  w.onmessage=({data:r})=>{
   if(worker!==w)return
   if(r.error)return fail(r.error)
   if(r.progress!=null){status('正在查找首领战斗 · '+r.progress+'%');return}
   w.terminate();worker=null;status('');done(r)
  }
  w.postMessage(job)
 }
 function load(f){
  if(!f)return
  reset();file=f;if(current?.pulls?.length)$('Pick').textContent='返回活动回放';$('Drop').hidden=true;$('FileInfo').textContent=file.name
  status('正在读取本地日志…')
  run({file},r=>index(r,file.name+' · 临时预览'))
 }
 function index(r,title){
   if(!r.pulls.length){reset();status('没有找到有效的 ENCOUNTER_START 首领战，请检查日志和编码。',true);return}
   pulls=r.pulls
   $('Drop').hidden=true
   $('Studio').hidden=false
   $('FileInfo').textContent=title+' · '+pulls.length+' 场战斗'+(r.skipped?' · 已跳过 '+r.skipped+' 条无效或过短记录':'')
   const bosses=new Map(pulls.map(p=>[p.id,p.boss]))
   for(const [id,label] of bosses)$('Boss').add(new Option(label,id))
   $('Boss').value=pulls.at(-1).id
   chooseBoss()
 }
 function chooseBoss(){
  $('Pull').replaceChildren()
  let n=0
  pulls.forEach((p,i)=>{
   if(p.id===$('Boss').value)$('Pull').add(new Option(`第 ${++n} 次 · ${p.stamp} · ${p.result} · ${clock(p.duration)}`,i))
  })
  $('Pull').selectedIndex=n-1
  choosePull()
 }
 let cancelCompare
 function readAttempt(p){
  if(p.key)return api('replay/'+p.key)
  // A preview comparison must not replace the displayed fight or write to the book.
  return new Promise((resolve,reject)=>{
   const w=new Worker(new URL('./replay-log.mjs',import.meta.url),{type:'module'})
   function finish(data){
    w.terminate();cancelCompare=null
    if(data)resolve(data)
    else reject(new Error('未载入对比场次'))
   }
   w.onerror=cancelCompare=()=>finish()
   w.onmessage=e=>finish(e.data.data)
   w.postMessage({file,pull:p})
  })
 }
 function choosePull(){
  report.cancel();cancelCompare?.()
  closeDetail()
  pause();pull=pulls[+$('Pull').value];$('View').hidden=true;status('正在解析 '+pull.boss+'…')
  const seq=++request
  if(!pull.key)return run({file,pull},r=>display(r.data))
  api('replay/'+pull.key).then(r=>{
   if(seq===request)display(unpack(r,pull,current))
  }).catch(e=>{if(seq===request)status(e.message,true)})
 }
 function display(parsed){
   status('');data=parsed
   lookup=new Map([...data.players,...data.enemies].map(u=>[u.id,u]))
   units=[...data.players,...data.focus.map(id=>lookup.get(id))]
   chosen=null;mode='casts';t=Math.min(5000,Math.floor(pull.duration/4))
   $('View').hidden=false;$('Zoom').value='1';$('Search').value=''
   $('Actor').replaceChildren(new Option('全部技能',''),new Option('主要敌人','boss'),new Option('全团玩家','team'))
   units.forEach((u,i)=>{
    u.color=u.player?classes[u.classKey]?.[1]||colors[i%colors.length]:'#ffb260'
    if(u.classKey&&!images.has(u.classKey)){
     const img=new Image()
     img.onload=draw;img.src='/classes/'+u.classKey+'.jpg'
     images.set(u.classKey,img)
    }
    $('Actor').add(new Option(u.label,u.id))
   })
   $('Seek').max=pull.duration
   $('Size').textContent=data.players.length+' 人'
   $('Deaths').textContent='死亡 · '+data.deaths.length
   $('Pins').innerHTML=data.deaths.map(d=>`<i style="left:${100*d.t/pull.duration}%"></i>`).join('')
   $('Roster').innerHTML=data.players.map((u,i)=>{
    const cls=classes[u.classKey]?.[0]||'未知职业'
    const img=u.classKey?`<img src="/classes/${u.classKey}.jpg" alt="${cls}">`:'●'
    return `<button data-unit="${i}" title="${esc(u.name)} · ${cls}"><i style="background:${u.color}"></i><b>${img}<strong>${esc(u.label)}</strong></b><span></span><em></em></button>`
   }).join('')
   roster=[...$('Roster').children]
   consumables.load(data.players)
   const model=stats.load(data,pull)
   const cues=mechanics.load(model,lookup,pull.duration)
   report.load(data,pull,model,pulls.filter(p=>p.id===pull.id),readAttempt,cues)
   bounds=extent(units)
   loadFloor()
   $('Hint').textContent=bounds?'':'本场没有可用坐标，仍可查看事件'
   if(!data.players.length&&!data.events.length)status('这一场没有识别到玩家或技能事件，请检查日志版本。',true)
   filterEvents();draw()
 }
 $('File').onchange=e=>{load(e.target.files[0]);e.target.value=''}
 $('Pick').onclick=()=>{if(current?.pulls?.length&&$('Pick').textContent==='返回活动回放'){linked='';show(true,current)}else $('File').click()}
 $('Drop').onclick=()=>$('File').click()
 root.ondragover=e=>{e.preventDefault();$('Drop').classList.add('drag')}
 root.ondragleave=()=>$('Drop').classList.remove('drag')
 root.ondrop=e=>{e.preventDefault();$('Drop').classList.remove('drag');load(e.dataTransfer.files[0])}
 $('Boss').onchange=chooseBoss;$('Pull').onchange=choosePull;$('Clear').onclick=reset
 function select(u,follow=true){
  chosen=u
  report.sync(u)
  if(follow){
   mode='casts';$('Search').value='';$('Actor').value=u?.id||'';filterEvents()
  }
  draw()
 }
 $('Roster').onclick=e=>{
  const b=e.target.closest('button')
  if(b){const u=units[+b.dataset.unit];select(u===chosen?null:u)}
 }
 $('Canvas').onclick=e=>{
  const hit=boxes.find(b=>Math.hypot(b.x-e.offsetX,b.y-e.offsetY)<14)
  select(hit?.u===chosen?null:hit?.u||null)
 }
 const detail=document.createElement('div')
 const spells=new Map(),pending=new Map(),queue=[]
 let loading=0
 function drain(){
  while(loading<4&&queue.length){
   const {id,resolve}=queue.shift()
   loading++
   api('spell-icon/'+id).then(r=>{
    if(spells.size>=512)spells.delete(spells.keys().next().value)
    spells.set(id,r)
    resolve(r)
   }).catch(()=>resolve(null)).finally(()=>{pending.delete(id);loading--;drain()})
  }
 }
 function getSpell(id){
  if(spells.has(id))return Promise.resolve(spells.get(id))
  if(!pending.has(id)){
   pending.set(id,new Promise(resolve=>queue.push({id,resolve})))
   drain()
  }
  return pending.get(id)
 }
 function spellIcon(e){
  if(!e.spell)return ''
  return `<span class="rpAbilityIcon ${e.heal?'green':'red'}" ${e.spellId?'data-spell-id="'+e.spellId+'"':''} aria-hidden="true">${e.spellId?'':icon(e.heal?'plus':'swords')}</span>`
 }
 async function fillIcon(box){
  const info=await getSpell(box.dataset.spellId)
  if(!box.isConnected)return
  if(!info?.src){box.innerHTML=icon(box.classList.contains('green')?'plus':'swords');return}
  const img=new Image()
  img.alt='';img.onload=()=>box.replaceChildren(img);img.src=info.src
 }
 const tip=document.createElement('div')
 tip.id='rpSpellTip';tip.hidden=true;tip.setAttribute('role','tooltip')
 root.append(tip)
 let spellTarget,spellTimer,deathTimer,deathTarget,tipVersion=0
 function hideSpell(){
  tipVersion++
  clearTimeout(spellTimer)
  spellTarget=null;tip.hidden=true
 }
 function scheduleSpell(el,instant=false){
  if(el===spellTarget&&!instant)return
  hideSpell()
  const box=el?.querySelector('[data-spell-id]')
  if(!box)return
  spellTarget=el
  if(instant)showSpell(el,box)
  else spellTimer=setTimeout(()=>showSpell(el,box),1000)
 }
 async function showSpell(el,box){
  if(!el.isConnected||el!==spellTarget)return
  const version=tipVersion
  const id=box.dataset.spellId
  function paint(info,loading=false){
   const name=info?.name||el.dataset.spellName
   const lines=info?.desc||[],buff=(info?.buff||[]).filter(v=>!lines.includes(v))
   const paragraphs=lines.map(v=>`<p>${esc(v)}</p>`).join('')
   tip.innerHTML=`<div>${info?.src?'<img alt="" src="'+esc(info.src)+'">':''}<b>${esc(name)}</b><small>#${id}</small></div>
    ${paragraphs}${buff.length?'<section>'+buff.map(v=>'<p>'+esc(v)+'</p>').join('')+'</section>':''}
    ${!lines.length&&!buff.length?'<p>'+(loading?'正在查询…':'Wowhead 暂无可用说明')+'</p>':''}<small>Wowhead · 无限服</small>`
   tip.hidden=false
   const rect=el.getBoundingClientRect(),w=tip.offsetWidth,h=tip.offsetHeight
   const outer=detail.contains(el)||el===anchorRow?detail.getBoundingClientRect():rect
   let x=outer.left-w-10,y=rect.top
   if(x<8){
    if(outer.right+w+18<innerWidth)x=outer.right+10
    else{x=limit(rect.left,8,innerWidth-w-8);y=rect.top>h+12?rect.top-h-8:rect.bottom+8}
   }
   tip.style.left=limit(x,8,innerWidth-w-8)+'px'
   tip.style.top=limit(y,8,innerHeight-h-8)+'px'
  }
  if(!spells.has(id))paint(null,true)
  const info=await getSpell(id)
  if(version===tipVersion&&spellTarget===el&&el.isConnected)paint(info)
 }
 detail.id='rpDeathDetail';detail.hidden=true;detail.setAttribute('role','tooltip')
 root.append(detail)
 let anchorRow,closeTimer
 function closeDetail(){
  clearTimeout(deathTimer);deathTarget=null;hideSpell()
  clearTimeout(closeTimer)
  anchorRow?.removeAttribute('aria-describedby')
  anchorRow=null;detail.hidden=true;detail.replaceChildren()
 }
 function delayClose(){
  clearTimeout(closeTimer);closeTimer=setTimeout(closeDetail,220)
 }
 function openDetail(b){
  if(mode!=='deaths'||!b)return
  clearTimeout(closeTimer)
  if(b===anchorRow)return
  closeDetail()
  const d=events[+b.dataset.event],player=lookup.get(d.id)
  const fmt=n=>n.toLocaleString('en-US')
  let damage=0,healing=0,absorbed=0
  const rows=d.recent.map(e=>{
   const owner=lookup.get(e.petOwnerId)
   const source=owner?owner.label+' · '+e.source:lookup.get(e.sourceId)?.label||e.source
   const value=e.heal?Math.max(0,e.amount-e.excess):e.amount
   if(e.absorb)absorbed+=value
   if(e.heal)healing+=value
   else damage+=value
   const extra=e.excess?(e.heal?'过量治疗 ':'过量伤害 ')+fmt(e.excess):''
   return `<div class="rpHit">
    <time>−${((d.t-e.t)/1000).toFixed(3)}</time>
    <div class="rpAbility" data-spell-name="${esc(e.spell)}">
     ${spellIcon(e)}
     <div>${esc(e.spell)}<small>${esc(source)}</small></div>
    </div>
    <div class="${e.absorb?'rsAbsorb':e.heal?'green':'red'}">${e.absorb?'吸收 ':e.heal?'+':'−'}${fmt(value)}${extra?'<small>'+extra+'</small>':''}</div>
    <span>${e.hp==null?'—':fmt(e.hp)}</span>
   </div>`
  }).join('')
  detail.innerHTML=`<div class="rpDeathTitle"><b>${esc(player.label)} · 死亡前 10 秒</b><time>${clock(d.t)}.${String(d.t%1000).padStart(3,'0')}</time></div>
   <div class="rpTotals"><span class="red">伤害 ${fmt(damage)}</span><span class="green">有效治疗 ${fmt(healing)}</span>${absorbed?`<span class="rsAbsorb">其中吸收 ${fmt(absorbed)}</span>`:''}<span>${d.recent.length} 条</span></div>
   <div class="rpHit rpHitHead"><span>距死亡 / 秒</span><span>技能 · 来源</span><span>数值</span><span>剩余血量</span></div>
   <div class="rpHitBody">${rows||'<p>本场该时段没有可读取的伤害或治疗记录</p>'}</div>`
  anchorRow=b;b.setAttribute('aria-describedby',detail.id)
  detail.hidden=false
  detail.querySelectorAll('[data-spell-id]').forEach(fillIcon)
  const r=b.getBoundingClientRect(),w=detail.offsetWidth,h=detail.offsetHeight
  const side=r.left>=w+16
  detail.style.left=(side?r.left-w-6:(innerWidth-w)/2)+'px'
  detail.style.top=limit(side?r.top+(r.height-h)/2:r.top>innerHeight/2?r.top-h-6:r.bottom+6,8,innerHeight-h-8)+'px'
  const body=detail.querySelector('.rpHitBody')
  body.scrollTop=body.scrollHeight
  body.onscroll=()=>{if(body.contains(spellTarget))hideSpell()}
 }
 const list=$('Events')
 const visibleIcons=new IntersectionObserver(entries=>{
  for(const {target,isIntersecting} of entries)if(isIntersecting&&target.isConnected){
   visibleIcons.unobserve(target);fillIcon(target)
  }
 },{root:list,rootMargin:'120px'})
 list.onpointerover=e=>{
  if(e.pointerType==='touch')return
  const row=e.target.closest('[data-event]')
  if(mode==='casts'){scheduleSpell(row);return}
  if(anchorRow===row&&row){
   clearTimeout(closeTimer)
   scheduleSpell(e.target.closest('.rpAbilityIcon,small')?row:null)
   return
  }
  if(deathTarget===row)return
  closeDetail()
  if(!row)return
  deathTarget=row
  deathTimer=setTimeout(()=>{
   if(row.isConnected&&row===deathTarget){
    openDetail(row)
    if(row.querySelector('.rpAbilityIcon:hover,small:hover'))scheduleSpell(row,true)
   }
  },1000)
 }
 list.onpointerleave=()=>{clearTimeout(deathTimer);deathTarget=null;hideSpell();delayClose()}
 list.onfocusin=e=>{
  if(!e.target.matches(':focus-visible'))return
  const row=e.target.closest('[data-event]')
  if(mode==='casts')scheduleSpell(row,true)
  else openDetail(row)
 }
 list.onfocusout=()=>{hideSpell();delayClose()}
 detail.onpointerenter=()=>clearTimeout(closeTimer)
 detail.onpointerover=e=>{if(e.pointerType!=='touch')scheduleSpell(e.target.closest('.rpAbility'))}
 detail.onpointerleave=()=>{hideSpell();delayClose()}
 detail.onclick=e=>scheduleSpell(e.target.closest('.rpAbility'),true)
 document.addEventListener('keydown',e=>{if(e.key==='Escape')closeDetail()})
 document.addEventListener('pointerdown',e=>{
  if(anchorRow&&!anchorRow.contains(e.target)&&!detail.contains(e.target))closeDetail()
 })
 window.addEventListener('resize',closeDetail)
 window.addEventListener('scroll',closeDetail)
 list.onscroll=()=>{if(!spellTarget||!$('MechanicTime').contains(spellTarget))closeDetail()}
 function filterEvents(){
  closeDetail()
  visibleIcons.disconnect()
  const deaths=mode==='deaths',id=$('Actor').value,q=$('Search').value.trim().toLowerCase()
  $('Casts').classList.toggle('on',!deaths);$('Deaths').classList.toggle('on',deaths)
  $('Filter').hidden=deaths
  events=deaths?data.deaths:data.events.filter(e=>{
   const u=lookup.get(e.id)
   return (!id||id===u.id||id==='boss'&&data.focus.includes(e.id)||id==='team'&&u.player)&&
     (!q||[u.name,e.spell,lookup.get(e.target)?.name].join(' ').toLowerCase().includes(q))
  })
  active=-1
  $('Events').innerHTML=events.length?events.map((e,i)=>{
   const u=lookup.get(e.id),target=lookup.get(e.target)
   const text=deaths?(e.spell?'最近伤害 · '+e.spell:'无近期伤害记录'):e.action+' · '+e.spell
   return `<button data-event="${i}" data-spell-name="${esc(e.spell)}"><time>${clock(e.t)}</time>${spellIcon(e)}<div><b style="color:${deaths?'#ff8984':u.color||'#b8c4d6'}">${esc(u.label)}</b>${!deaths&&target&&target!==u?' → '+esc(target.label):''}<small>${esc(text)}</small></div></button>`
  }).join(''):'<div class="empty">'+(deaths?'本场无玩家死亡':'没有匹配的技能')+'</div>'
  list.querySelectorAll('[data-spell-id]').forEach(box=>visibleIcons.observe(box))
  highlight(true)
 }
 function highlight(force=false){
  const next=indexAt(events,t)
  if(!force&&next===active)return
  const list=$('Events'),rows=list.children
  rows[active]?.classList.remove('now');active=next
  const el=rows[active]
  if(el){
   el.classList.add('now')
   if((mode==='casts'&&!list.contains(spellTarget))||force)list.scrollTop=el.offsetTop-list.clientHeight*.36
  }else list.scrollTop=0
 }
 $('Events').onclick=e=>{
  const b=e.target.closest('[data-event]')
  if(!b)return
  const item=events[+b.dataset.event]
  pause();t=item.t;select(lookup.get(item.id),false)
  if(mode==='deaths')openDetail(b)
  else scheduleSpell(b,true)
 }
 $('Casts').onclick=()=>{mode='casts';filterEvents()}
 $('Deaths').onclick=()=>{mode='deaths';filterEvents()}
 $('Actor').onchange=()=>{chosen=lookup.get($('Actor').value)||null;report.sync(chosen);filterEvents();draw()}
 $('Search').oninput=filterEvents
 function pause(){
  cancelAnimationFrame(frame);frame=0;$('Play').textContent='播放'
  if(data&&!root.hidden&&!$('View').hidden)stats.update(t,chosen)
 }
 function step(now){
  t=Math.min(pull.duration,t+(now-last)*Number($('Speed').value));last=now
  draw()
  if(t>=pull.duration)pause()
  else frame=requestAnimationFrame(step)
 }
 $('Play').onclick=()=>{
  if(frame)return pause()
  if(t>=pull.duration)t=0
  last=performance.now();frame=requestAnimationFrame(step);$('Play').textContent='暂停'
 }
 function seek(value){pause();t=limit(value,0,pull.duration);draw();highlight(true)}
 $('Seek').oninput=e=>seek(+e.target.value)
 $('Next').onclick=()=>seek(t+5000);$('Back').onclick=()=>seek(t-5000)
 for(const key of ['Names','Trails','Zoom'])$(key).onchange=draw
 $('Background').onchange=()=>{if(+$('Zoom').value===0)$('Zoom').value='1';draw()}
 $('Mini').onclick=()=>{$('Zoom').value='0';draw()}
 document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()})
 function extent(group){
  let l=Infinity,r=-Infinity,b=Infinity,a=-Infinity
  for(const u of group)for(const {x,y} of u.positions){
   l=Math.min(l,x);r=Math.max(r,x);b=Math.min(b,y);a=Math.max(a,y)
  }
  if(Number.isFinite(l))return {x:(l+r)/2,y:(a+b)/2,w:Math.max(30,r-l),h:Math.max(30,a-b)}
 }
 function blood(s){
  return s.dead?'死亡':!s.p?'—':(t-s.p.t>5000?'~':'')+Math.round(100*s.p.hp/s.p.max)+'%'
 }
 function draw(){
  if(!data||root.hidden||$('View').hidden)return
  stats.update(t,chosen,!!frame)
  $('Time').textContent=clock(t)+' / '+clock(pull.duration);$('Seek').value=t
  const states=new Map(units.map(u=>[u,stateAt(u,t)]))
  const overlay=mechanics.update(t,states)
  if(chosen&&!states.has(chosen))states.set(chosen,stateAt(chosen,t))
  let seen=0
  roster.forEach((b,i)=>{
   const u=units[i],s=states.get(u)
   if(s.x!=null)seen++
   b.classList.toggle('focused',chosen===u)
   b.classList.toggle('fallen',s.dead)
   b.children[0].style.width=(s.p&&!s.dead?100*s.p.hp/s.p.max:0)+'%'
   const hp=blood(s),cast=s.cast?.spell||''
   if(b.children[2].textContent!==hp)b.children[2].textContent=hp
   if(b.children[3].textContent!==cast)b.children[3].textContent=cast
  })
  const u=chosen||lookup.get(data.focus[0]),s=states.get(u)
  $('Inspect').textContent=u?[u.label,classes[u.classKey]?.[0],blood(s),s.p&&!s.dead?s.p.hp+' / '+s.p.max:'',s.cast?.spell,s.x!=null?'X '+s.x.toFixed(1)+'  Y '+s.y.toFixed(1):'无近期坐标'].filter(Boolean).join('　'):'可定位 '+seen+' 人'
  highlight()
  boxes=[]
  const c=$('Canvas'),ctx=c.getContext('2d'),w=c.clientWidth,h=c.clientHeight,dpr=Math.min(2,devicePixelRatio)
  if(!w||!h)return
  if(c.width!==Math.round(w*dpr)||c.height!==Math.round(h*dpr)){c.width=Math.round(w*dpr);c.height=Math.round(h*dpr)}
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h)
  if(!bounds)return
  const mapped=texture&&$('Background').checked,zoom=+$('Zoom').value,whole=mapped&&zoom===0
  $('Whole').disabled=!mapped
  // A nearly stationary pull should still show the surrounding room.
  const minSpan=floor?.zone===230?80:30
  const scale=(zoom||1)*Math.min((w-60)/Math.max(minSpan,bounds.h),(h-75)/Math.max(minSpan,bounds.w))
  const anchor=zoom>1&&chosen&&s?.x!=null?s:bounds
  const grid=scale<1?100:scale<3?20:scale>14?5:10,space=grid*scale
  // World X runs north, Y west. Actors, trails and hit-testing use one camera.
  let point=p=>[w/2+(anchor.y-p.y)*scale,h/2+(anchor.x-p.x)*scale]
  $('Mini').hidden=!mapped||whole
  if(whole){
   const k=Math.min(w/floor.width,h/floor.height)
   const left=(w-floor.width*k)/2,top=(h-floor.height*k)/2
   ctx.globalAlpha=.85
   ctx.drawImage(texture,0,0,floor.width,floor.height,left,top,floor.width*k,floor.height*k)
   ctx.globalAlpha=1
   point=p=>{const {u,v}=project(floor,p);return [left+u*k,top+v*k]}
  }else{
   if(mapped){
    drawFloor(ctx,floor,texture,anchor,scale,w,h)
    const key=[anchor.x,anchor.y,scale,w,h].join(',')
    if(lastMini!==key){
     const mc=mini.getContext('2d')
     mc.clearRect(0,0,mini.width,mini.height)
     overview(mc,floor,texture,anchor,scale,mini.width,mini.height,w,h)
     lastMini=key
    }
   }
   const [gx,gy]=point(bounds)
   ctx.beginPath()
   for(let x=gx%space;x<w;x+=space){ctx.moveTo(x,0);ctx.lineTo(x,h)}
   for(let y=gy%space;y<h;y+=space){ctx.moveTo(0,y);ctx.lineTo(w,y)}
   ctx.strokeStyle=mapped?'#fae4ae2a':'#8faccc23';ctx.lineWidth=1;ctx.stroke()
  }
  const place=mapped?floor.name:(texture?'坐标网格':mapState)
  const info=place+' · '+(whole?'整层':'每格 '+grid+' 码')+' · 定位 '+seen+'/'+data.players.length
  if($('MapLabel').textContent!==info)$('MapLabel').textContent=info
  ctx.font='12px "Segoe UI",sans-serif';ctx.textAlign='left'
  const order=units.filter(v=>v!==chosen)
  if(chosen)order.push(chosen)
  for(const v of order){
   const st=states.get(v)
   if(st.x==null)continue
   const [x,y]=point(st),color=v.color||'#ffb260'
   if($('Trails').checked){
    ctx.beginPath();ctx.moveTo(x,y)
    let prev={...st,t}
    for(let j=st.i;j>=0;j--){
     const p=v.positions[j]
     if(t-p.t>(chosen===v?10000:5000)||prev.t-p.t>2000||Math.hypot(prev.x-p.x,prev.y-p.y)>22)break
     ctx.lineTo(...point(p));prev=p
    }
    ctx.lineWidth=v===chosen?3:1.6;ctx.strokeStyle=color+(chosen===v?'ff':'83');ctx.stroke()
   }
   if(x<0||y<0||x>w||y>h)continue
   boxes.unshift({x,y,u:v,st,color})
  }
  const labels=[$('MapLabel'),$('Mini')].filter(el=>!el.hidden).map(el=>({
   x:el.offsetLeft,y:el.offsetTop,w:el.offsetWidth,h:el.offsetHeight
  }))
  if(overlay)labels.push(...overlay(ctx,point,boxes,w,h,labels))
  for(const {x,y,u:v,st,color} of boxes.slice().reverse()){
   ctx.save();ctx.translate(x,y)
   ctx.strokeStyle='#0a111c';ctx.lineWidth=1.5
   const img=images.get(v.classKey)
   if(img?.naturalWidth){
    const radius=chosen===v?12:w<450?8:10
    ctx.save()
    ctx.globalAlpha=st.dead?.35:st.age>1500?.5:1
    ctx.beginPath();ctx.arc(0,0,radius,0,Math.PI*2);ctx.clip()
    ctx.drawImage(img,-radius,-radius,2*radius,2*radius)
    ctx.restore()
    ctx.strokeStyle=st.dead?'#ff7378':color;ctx.stroke()
   }
   if(st.dead){
    ctx.strokeStyle='#ff7378';ctx.lineWidth=3;ctx.beginPath()
    ctx.moveTo(-5,-5);ctx.lineTo(5,5);ctx.moveTo(-5,5);ctx.lineTo(5,-5);ctx.stroke()
   }else if(!img?.naturalWidth){
    ctx.beginPath()
    if(v.player)ctx.arc(0,0,6,0,Math.PI*2)
    else{ctx.moveTo(0,-10);ctx.lineTo(10,0);ctx.lineTo(0,10);ctx.lineTo(-10,0);ctx.closePath()}
    ctx.fillStyle=st.age>1500?'#131e2a':color;ctx.fill()
    if(st.age>1500)ctx.strokeStyle=color
    ctx.stroke()
   }
   if(v===chosen){ctx.beginPath();ctx.arc(0,0,15,0,Math.PI*2);ctx.strokeStyle='#ffe2a6';ctx.lineWidth=2;ctx.stroke()}
   ctx.restore()
  }
  for(const {x,y,u:v,st,color} of boxes){
   if(!$('Names').checked&&chosen!==v)continue
   const name=v.label.slice(0,14)+(v.player?'':' '+blood(st))
   const width=ctx.measureText(name).width+8,left=limit(x-width/2,2,w-width-2)
   const top=[y-29,y+11,y-46,y+28].find(a=>a>2&&a<h-18&&!labels.some(l=>l.x<left+width&&l.x+l.w>left&&l.y<a+17&&l.y+(l.h||19)>a)&&!boxes.some(b=>b.x>left-5&&b.x<left+width+5&&b.y>a-5&&b.y<a+21))
   if(top==null&&chosen!==v)continue
   const ty=top??limit(y-29,2,h-18)
   labels.push({x:left,y:ty,w:width})
   ctx.fillStyle='#0a101bd9';ctx.fillRect(left,ty,width,16)
   ctx.fillStyle=v===chosen?'#ffdf99':st.dead?'#ff8984':color
   ctx.fillText(name,left+4,ty+12)
  }
 }
 new ResizeObserver(draw).observe($('Canvas'))
 let current
 function show(visible,r){
  root.hidden=!visible
  if(!visible){pause();closeDetail();return}
  current=r
  const next=r.id+':'+r.name+':'+r.date+':'+(r.pulls||[]).map(p=>p.key).join(',')
  if(next!==linked){
   reset();linked=next;$('Pick').textContent='临时预览'
   const title=r.date+' · '+r.name
   if(r.pulls?.length)index({pulls:r.pulls},title)
   else $('FileInfo').textContent=title+' · 在团队总览导入日志即可保存活动回放'
  }else draw()
 }
 return {show}
}
