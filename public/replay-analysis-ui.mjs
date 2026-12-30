import {activeAura,auraRows,buildAnalysis,overlaps,totals,segments} from './replay-analysis.mjs'

const tabs={summary:'总览',taken:'承受伤害',damage:'伤害目标',healing:'治疗流向',interrupts:'打断',dispels:'驱散',buffs:'增益',debuffs:'减益',playerCasts:'玩家施法',bossCasts:'首领机制'}
const number=n=>Math.round(n).toLocaleString('zh-CN')
const pct=v=>(100*v).toFixed(1)+'%'
const seconds=n=>(n/1000).toFixed(2)+' 秒'
const groupBy=(events,fn)=>{
 const groups=new Map()
 for(const e of events){
  const k=fn(e)
  if(!groups.has(k))groups.set(k,[])
  groups.get(k).push(e)
 }
 return [...groups].sort((a,b)=>b[1].length-a[1].length)
}
const limits=(v,min,max)=>Math.max(min,Math.min(max,v))
const palette=['#efad68','#75d0c3','#85aeed','#c09ce1','#ef8996','#95cd85']
export function setupAnalysis(root,{esc,clock,seek,select,spellIcon,fillIcon,scheduleSpell,hideSpell,range,knownBuffs,effects}){
 const $=s=>root.querySelector(s)
 root.innerHTML=`<div class="raTabs" role="group" aria-label="复盘分析">${Object.entries(tabs).map(([k,v])=>`<button data-tab="${k}" aria-pressed="${k==='summary'}">${v}</button>`).join('')}</div>
 <div class="raBody" hidden>
  <div class="raToolbar">
   <b class="raTitle"></b><select aria-label="分析团员" class="raPerson"></select>
   <select aria-label="分析对象" class="raTarget"></select>
   <select aria-label="首领战分段依据" class="raPhase" hidden></select>
   <select aria-label="光环作用对象" class="raSide" hidden><option value="team">团员身上</option><option value="boss">主要敌人身上</option><option value="enemy">所有敌人身上</option></select>
   <input type="search" class="raSearch" placeholder="搜索技能、角色或 ID" aria-label="筛选分析记录">
   <button class="raClear">清除筛选</button>
  </div>
  <div class="raResult"></div>
 </div>`
 const body=$('.raBody'),output=$('.raResult'),person=$('.raPerson'),target=$('.raTarget'),query=$('.raSearch')
 const boards=root.parentElement.querySelector('.rsBoards'),rule=root.parentElement.querySelector('.rsRule'),phase=$('.raPhase'),side=$('.raSide')
 const observer=new IntersectionObserver(entries=>{
  for(const {target:box,isIntersecting} of entries)if(isIntersecting&&box.isConnected){observer.unobserve(box);fillIcon(box)}
 },{rootMargin:'80px'})
 let type='summary',model,data,duration,from,to,now,live,player,expanded='',limit=60,last='',lastPaint=0
 let hold=false,hover=null,details=60
 let effectsAt=-1,effectKey='',effectMode='debuffs'
 effects.innerHTML='<div class="raEffectBar"><b>当前效果</b><button data-kind="debuffs" aria-pressed="true">减益</button><button data-kind="buffs" aria-pressed="false">增益</button><small></small><button data-all>覆盖率 ↘</button></div><div class="raEffectList"></div>'
 const list=effects.querySelector('.raEffectList')
 const effectIcons=new IntersectionObserver(entries=>{
  for(const {target:box,isIntersecting} of entries)if(isIntersecting&&box.isConnected){effectIcons.unobserve(box);fillIcon(box)}
 },{root:list,rootMargin:'80px'})
 effects.onclick=e=>{
  const b=e.target.closest('button')
  if(!b)return
  if(b.dataset.kind){
   effectMode=b.dataset.kind
   effects.querySelectorAll('[data-kind]').forEach(el=>el.setAttribute('aria-pressed',String(el===b)))
   effectsAt=-1;liveEffects()
  }else if(b.hasAttribute('data-all')){
   change(effectMode);root.scrollIntoView({block:'start'})
  }else if(b.dataset.actor)select(data.players.find(p=>p.id===b.dataset.actor)||null)
 }
 effects.onpointerover=e=>{if(e.pointerType!=='touch')scheduleSpell(e.target.closest('[data-spell-name]'))}
 effects.onpointerleave=hideSpell
 function liveEffects(){
  if(effects.hidden)return
  const tick=Math.floor(now/200)
  if(effectsAt===tick)return
  effectsAt=tick
  const active=[]
  for(const w of model[effectMode]){
   if((player?w.target!==player.id:!model.players.has(w.target))||now<w.t||now>w.end)continue
   const state=activeAura(w,now)
   if(state)active.push({w,...state})
  }
  active.sort((a,b)=>(a.remaining??Infinity)-(b.remaining??Infinity)||b.w.t-a.w.t)
  const key=effectMode+'-'+player?.id+'-'+active.map(({w})=>[w.source,w.target,w.spellId,w.t].join('/')).join(',')
  if(key!==effectKey){
   if(list.matches(':hover'))hideSpell()
   effectKey=key
   effects.querySelector('small').textContent=(player?.label||'全团')+' · '+active.length+' 个效果'
   list.innerHTML=active.map(({w})=>`<button data-actor="${esc(w.target)}" data-spell-name="${esc(w.spell)}" class="${w.debuff?'harm':'help'}">${spellIcon({...w,heal:!w.debuff})}<span>${player?'':label(w.target)+' · '}${esc(w.spell)}</span><b></b></button>`).join('')||'<span>当前没有记录到生效中的'+tabs[effectMode]+'</span>'
   effectIcons.disconnect()
   for(const el of list.querySelectorAll('[data-spell-id]'))effectIcons.observe(el)
  }
  active.forEach(({stacks,remaining},i)=>{
   const tag=list.children[i].lastElementChild
   const value=(stacks>1?stacks+' 层 ':'')+(remaining==null?'':Math.ceil(remaining/1000)+'s')
   if(tag.textContent!==value)tag.textContent=value
  })
 }
 const label=id=>esc(model.label(id))
 const period=()=>live?[0,now]:[from,to]
 const stamp=t=>clock(t)+'.'+String(Math.floor(t%1000)).padStart(3,'0')
 const jump=(t,txt=stamp(t))=>`<button class="raJump" data-seek="${t}">${esc(txt)}</button>`
 const ability=(e,good=false)=>`<span class="raSkill" data-spell-name="${esc(e.spell)}">${spellIcon({...e,heal:good})}<span>${esc(e.spell||'未知技能')}</span></span>`
 const meter=(ratio,color='#ecae6c')=>`<span class="raMeter"><i style="background:${color};width:${pct(limits(ratio,0,1))}"></i></span>`
 const table=(cols,html)=>`<div class="raScroll"><table><thead><tr>${cols.map(c=>'<th>'+c+'</th>').join('')}</tr></thead><tbody>${html}</tbody></table></div>`
 const line=cols=>'<tr>'+cols.map(c=>'<td>'+c+'</td>').join('')+'</tr>'
 const hint=s=>'<p class="raNote">'+s+'</p>'
 const more=(length,n=limit,extra=false)=>length>n?`<button class="raMore" data-more="${extra?1:0}">继续显示 · 剩余 ${length-n} 条</button>`:''
 const toggle=(key,html)=>`<button class="raExpand" aria-expanded="${expanded===key}" data-expand="${esc(key)}">${expanded===key?'▾':'▸'} ${html}</button>`
 const summary=(pairs)=>'<div class="raSummary">'+pairs.map(([name,value])=>`<span>${name} <b>${value}</b></span>`).join('')+'</div>'
 function configure(){
  expanded='';limit=details=60
  const set=new Map()
  let head='全部对象'
  const options=(events,key)=>{for(const e of events)if(e[key])set.set(e[key],model.label(e[key]))}
  if(type==='taken'){head='全部伤害来源';options(model.taken,'source')}
  else if(type==='damage'){head='全部攻击目标';options(model.damage,'target')}
  else if(type==='healing'){head='全部治疗目标';options(model.healing,'target')}
  else if(type==='buffs'||type==='debuffs'){head='全部来源';options(model[type],'source')}
  else if(type==='bossCasts'){head='全部主要敌人';options(model.bossCasts,'source')}
  else if(type==='playerCasts'){head='全部施法目标';options(model.playerCasts,'target')}
  else if(type==='interrupts'||type==='dispels'){head='全部目标';options(model[type],'target')}
  const count=new Map()
  for(const name of set.values())count.set(name,(count.get(name)||0)+1)
  const list=[new Option(head,'')]
  if(type==='damage')list.push(new Option('仅主要敌人','boss'),new Option('仅其他敌人','adds'))
  if(type==='buffs'||type==='debuffs')list.push(new Option('仅首领施加','boss'))
  for(const [id,name] of set)list.push(new Option(name+(count.get(name)>1?' · '+id.slice(-5):''),id))
  target.replaceChildren(...list);target.hidden=list.length===1
  person.hidden=type==='bossCasts'
  side.hidden=type!=='buffs'&&type!=='debuffs';side.value='team'
  phase.hidden=type!=='bossCasts'
  if(!phase.hidden){
   const spells=new Map(model.bossCasts.filter(e=>e.spellId).map(e=>[e.spellId,e.spell]))
   phase.replaceChildren(new Option('不分段',''),new Option('按首领血量分段','hp'),
    ...[...spells].map(([id,name])=>new Option('按 '+name+' · '+id+' 分段',id)))
  }
  if(type==='interrupts'){
   target.replaceChildren(new Option('团员打断',''),new Option('团员被打断','incoming'),new Option('查看敌方读条','casts'))
   target.hidden=false
  }
  if(type==='dispels')target.add(new Option('敌方驱散','incoming'))
  query.value=''
  $('.raTitle').textContent=tabs[type]
  last=''
 }
 function change(k){
  type=k;hover=null;hideMarker();hideSpell()
  for(const b of root.querySelectorAll('[data-tab]'))b.setAttribute('aria-pressed',String(b.dataset.tab===k))
  body.hidden=k==='summary'
  boards.hidden=rule.hidden=!body.hidden||!data.players.some(p=>Array.isArray(p.output))
  observer.disconnect()
  if(body.hidden){output.replaceChildren();return}
  configure();render()
 }
 function load(parsed,pull){
  data=parsed;duration=pull.duration;from=now=0;to=duration;player=null;live=false
  model=buildAnalysis(data,duration,knownBuffs)
  effects.hidden=!data.analysis;effectsAt=-1;effectKey=''
  person.replaceChildren(new Option('全部团员',''),...data.players.map(p=>new Option(p.label,p.id)))
  root.hidden=false;change(type)
  return model
 }
 function clear(){
  effectIcons.disconnect()
  observer.disconnect();hideMarker();hover=null;model=data=null;root.hidden=effects.hidden=true;output.replaceChildren();list.replaceChildren()
 }
 function update(t,p,mode,a,b,playing){
  if(!model)return
  now=t;live=mode;from=a;to=b
  if(p!==player){player=p;person.value=p?.id||'';expanded='';last='';effectsAt=-1}
  if(!playing)effectsAt=-1
  liveEffects()
  if(body.hidden)return
  const [lo,hi]=period()
  cursor(lo,hi)
  const key=[lo,hi,live,player?.id,(type==='buffs'||type==='debuffs')&&Math.floor(now/500)].join('/')
  if(last!==key&&(!playing||performance.now()-lastPaint>450||now===duration)&&!hold&&(!hover||!playing)){
   render()
  }
 }
 function cursor(lo,hi){
  const x=(now-lo)/Math.max(1,hi-lo)
  root.style.setProperty('--now',x>=0&&x<=1?pct(x):'-5%')
 }
 function amounts(events,lo,hi){
  const heal=type==='healing',hurt=type==='taken'
  const total=events.reduce((n,e)=>n+e.amount,0)
  const groups=totals(events,e=>e.target)
  const unit=heal?'有效治疗':hurt?'实际承伤':'有效伤害'
  const desc=heal?'含实际护盾吸收，按治疗对象汇总。':hurt?'取伤害事件实际值，扣除过量伤害，不重复累加近战和护盾吸收。':'按目标汇总，已扣除过量伤害。主要敌人按名称或最大血量估计。'
  let html=summary([[unit,number(total)],[heal?'HPS':hurt?'承伤 / 秒':'DPS',number(total*1000/Math.max(1,hi-lo))],['事件',events.length],...(heal?[['其中吸收',number(events.reduce((n,e)=>n+(e.absorb?e.amount:0),0))]]:[])])
  html+=hint(desc+' 展开一行查看技能和逐次记录，点击时间回到地图。')
  function breakdown(r){
   const parts=totals(r.events,e=>[e.source,e.pet,e.spellId,e.spell].join('/'))
   const body=parts.slice(0,details).map(v=>{
    const e=v.events[0]
    return line([jump(e.t),label(e.source),ability(e,heal)+(e.pet?' · '+esc(e.pet):''),v.count,number(v.amount),number(heal?v.over:v.peak)])
   }).join('')
   const hits=r.events.slice(0,details).map(e=>line([jump(e.t),label(e.source),ability(e,heal),e.pet?esc(e.pet):e.absorb?'吸收':'—',number(e.amount),!heal&&!hurt?'—':number(e.over)])).join('')
   const targetName=hurt?'伤害来源':heal?'治疗者':'输出者'
   return '<tr class="raSub"><td colspan="8">'+table(['首次时间',targetName,'技能','次数',unit,heal?'过量治疗':'最高单次'],body)+
    '<details '+(output.querySelector('.raSub details[open]')?'open':'')+'><summary>逐次记录 · '+r.count+' 条</summary>'+table(['时间',targetName,'技能','宠物 / 类型',unit,heal?'过量治疗':hurt?'过量伤害':'—'],hits)+more(r.count,details,true)+'</details></td></tr>'
  }
  const list=groups.slice(0,limit).map(r=>line([toggle(r.key,label(r.key)),meter(r.amount/Math.max(1,groups[0].amount),heal?'#59d7ac':hurt?'#ef8e85':'#efa962')+pct(r.amount/Math.max(1,total)),number(r.amount),r.count,number(r.peak),number(r.amount*1000/Math.max(1,hi-lo)),hurt?new Set(r.events.map(e=>e.source)).size:number(heal?r.absorb:r.pet),heal?pct(r.over/Math.max(1,r.amount+r.over)):hurt?number(r.over):new Set(r.events.map(e=>e.spell)).size])+(expanded===r.key?breakdown(r):'')).join('')
  return html+table([hurt?'承伤团员':heal?'治疗目标':'伤害目标','占比',unit,'次数','最高单次',heal?'HPS':hurt?'每秒承伤':'DPS',hurt?'来源数':heal?'其中吸收':'其中宠物',heal?'过量率':hurt?'过量伤害':'技能数'],list)+more(groups.length)
 }
 function controlTable(events){
  const kick=type==='interrupts',success=events.filter(e=>e.action!=='失败'),delays=success.filter(e=>e.delay!=null)
  const pairs=groupBy(success,e=>e.source).map(([id,list])=>[label(id),list.length])
  const head=summary([['成功',success.length],...(!kick?[['失败',events.length-success.length]]:[]),['平均响应',delays.length?seconds(delays.reduce((n,e)=>n+e.delay,0)/delays.length):'—'],...pairs])
  const text=kick?'匹配被打断技能的读条起点。切到「查看敌方读条」可核对哪些技能施放成功。':'按移除的效果计次，含偷取。响应从对应光环的首次获得开始计算。'
  return head+hint(text+' 无法唯一匹配时不估算响应时间。')+table(['时间','施法者','技能','目标',kick?'被打断技能':'移除效果','结果','响应时间'],events.slice(0,limit).map(e=>
   line([jump(e.t),label(e.source)+(e.pet?' · '+esc(e.pet):''),ability(e,true),label(e.target),ability({spell:e.extra,spellId:e.extraId}),esc(e.action),e.delay==null?'—':jump(e.t-e.delay,seconds(e.delay))])).join(''))+more(events.length)
 }
 function auraTable(windows,lo,hi){
  const groups=auraRows(windows,lo,hi,duration,live)
  const head=summary([[side.value==='team'?'覆盖团员':'覆盖敌人',new Set(groups.map(r=>r.target)).size],['技能',new Set(groups.map(r=>r.spellId)).size],['当前生效',groups.filter(r=>r.windows.some(w=>activeAura(w,now))).length]])
  const rows=groups.slice(0,limit).map(r=>{
   const key=r.target+'/'+r.spellId
   const active=r.windows.map(w=>activeAura(w,now)).filter(Boolean)
   const state=active.length?Math.max(...active.map(a=>a.stacks))+' 层 · '+(active.every(a=>a.remaining!=null)?'余 '+seconds(Math.max(...active.map(a=>a.remaining))):'结束未知'):'—'
   let html=line([toggle(key,ability(r,!r.debuff)),label(r.target),meter(r.uptime,r.debuff?'#ee8988':'#55d8ae')+pct(r.uptime),seconds(r.time),r.count+' / '+r.refresh,r.peak,state])
   if(key===expanded){
    const history=[]
    for(const w of r.windows){
     for(const [t,op,n] of w.changes)if(overlaps({t},lo,hi,duration,live))history.push({t,op,n,source:w.source})
     if(w.removed&&overlaps({t:w.end},lo,hi,duration,live))history.push({t:w.end,op:'消失',n:0,source:w.source})
    }
    const events=history.sort((a,b)=>a.t-b.t).slice(0,details).map(e=>line([jump(e.t),label(e.source),e.op,e.n])).join('')
    html+='<tr class="raSub"><td colspan="7">'+tracks([[r.spell,r.windows]],lo,hi,true)+(events?table(['时间','施加者','变化','层数'],events):hint('该光环在选区前已生效。'))+more(history.length,details,true)+'</td></tr>'
   }
   return html
  }).join('')
  return head+hint('按目标和技能合并覆盖时间。无移除记录时计至选区末尾，剩余时间标为未知。开战快照不计获得次数。展开查看施加者和层数变化。')+
   table(['技能','目标','覆盖率','累计时长','获得 / 刷新','峰值层数','播放位置'],rows)+more(groups.length)
 }
 function tracks(groups,lo,hi,aura=false){
  const pos=t=>100*limits((t-lo)/Math.max(1,hi-lo),0,1)
  const lanes=groups.map(([name,items],i)=>{
   const markers=items.map(e=>{
    const x=pos(e.t),width=pos(e.end??e.t)-x
    const text=stamp(e.t)+' '+e.spell+(e.target?' → '+model.label(e.target):'')
    return `<button class="raTick" aria-label="${esc(text)}" data-seek="${e.t}" data-clock="${esc(text)}" style="left:${x}%;width:${Math.max(0,width)}%;background:${aura?'#5dd8b1':e.status==='已打断'&&e.end<=hi?'#f57f83':palette[i%palette.length]}"></button>`
   }).join('')
   return `<div class="raLane"><span>${esc(name)} <em>× ${items.length}</em></span><div>${markers}</div></div>`
  }).join('')
  return '<div class="raTracks"><div class="raAxis"><span>'+clock(lo)+'</span><span>'+clock((lo+hi)/2)+'</span><span>'+clock(hi)+'</span></div>'+lanes+'</div>'
 }
 function phaseBar(){
  if(!phase.value||type!=='bossCasts')return ''
  const marks=segments(data,model,phase.value,live?now:duration)
  return '<div class="raPhases"><span>'+(phase.value==='hp'?'主目标首次降至 75% / 50% / 25%':'所选技能的读条或施放起点')+
   ' · 点击区间联动全部统计</span>'+marks.map(([a,b])=>`<button data-range="${a},${b}" aria-pressed="${!live&&a===from&&b===to}">${clock(a)} – ${clock(b)}</button>`).join('')+'</div>'
 }
 function bossEffects(lo,hi,q,source){
  const effects=model.debuffs.filter(w=>model.bosses.has(w.source)&&model.players.has(w.target)&&
   (!source||source===w.source)&&overlaps(w,lo,hi,duration,live)&&
   (!q||[w.spell,w.spellId,model.label(w.target),model.label(w.source)].join(' ').toLowerCase().includes(q)))
  if(!effects.length)return ''
  const grouped=groupBy(effects,w=>w.spell)
  return '<div class="raEffects"><b>首领施加的减益</b> · 按团员列出作用时段，点击时间定位</div>'+
   tracks(grouped,lo,hi,true)+table(['获得时间','效果','受影响团员','来源','移除时间','已覆盖'],effects.slice(0,limit).map(w=>
    line([jump(w.t),ability(w),label(w.target),label(w.source),w.removed&&w.end<=hi?jump(w.end):'—',seconds(Math.min(w.end,hi)-Math.max(lo,w.t))])).join(''))+more(effects.length)
 }
 function castTable(events,lo,hi){
  const boss=type==='bossCasts',interrupt=type==='interrupts'
  const spells=groupBy(events,e=>e.spellId||e.spell)
  const grouped=boss||player||interrupt?spells.map(([id,list])=>{
   const name=list[0].spell
   const sameName=spells.some(([other,otherList])=>other!==id&&otherList[0].spell===name)
   return [name+(sameName?' #'+id:''),list]
  }):groupBy(events,e=>model.label(e.source))
  const done=events.filter(e=>e.end!=null&&e.end<=hi&&e.status!=='已打断').length
  const kicked=events.filter(e=>e.status==='已打断'&&e.end<=hi).length
  const header=summary([['技能数',spells.length],['施放成功',done],['被打断',kicked],['未见结果',events.length-done-kicked]])
  const info=interrupt?'只列出有起点的敌方读条，施放成功不代表该技能可打断。':boss?'按主要敌人技能分行，显示读条与释放。目标为空表示日志未指定目标。':'选中团员后按技能分行。'
  return header+hint(info+' 色条表示读条时段，短线表示瞬发或单次事件，红色表示被打断。点击色条或时间定位。')+
   tracks(grouped.slice(0,limit),lo,hi)+table(['开始 / 记录时间','施法者','技能','目标','读条时长','结果','结束时间'],events.slice(0,limit).map(e=>{
    const complete=e.end!=null&&e.end<=hi
    return line([jump(e.t),label(e.source),ability(e),e.target?label(e.target):'—',complete&&e.end>e.t?seconds(e.end-e.t):'—',complete?e.status+(e.by?' · '+label(e.by):''):'未见结果',complete?jump(e.end):'—'])
   }).join(''))+more(events.length)
 }
 function render(){
  if(!model||body.hidden)return
  hover=null;hideSpell();hideMarker()
  const [lo,hi]=period(),user=player?.id,filter=target.value,q=query.value.trim().toLowerCase()
  last=[lo,hi,live,user,(type==='buffs'||type==='debuffs')&&Math.floor(now/500)].join('/')
  lastPaint=performance.now()
  const aura=type==='buffs'||type==='debuffs',control=type==='interrupts'||type==='dispels',enemyCasts=type==='interrupts'&&filter==='casts'
  const source=enemyCasts?model.casts:model[type],targetKey=type==='taken'||aura||type==='bossCasts'?'source':'target'
  const events=source.filter(e=>{
   if(!overlaps(e,lo,hi,duration,live))return false
   if(enemyCasts){
    if(model.players.has(e.source)||e.t===e.end||user&&user!==e.by&&user!==e.target)return false
   }else if(control&&filter==='incoming'){
    if(model.players.has(e.source)||!model.players.has(e.target)||user&&user!==e.target)return false
   }else{
    if(control&&!model.players.has(e.source))return false
    if(aura){
     if(side.value==='team'&&!model.players.has(e.target))return false
     if(side.value==='boss'&&!model.bosses.has(e.target))return false
     if(side.value==='enemy'&&!data.enemies.some(u=>u.id===e.target))return false
    }
    if(user&&type!=='bossCasts'&&user!==(type==='taken'||aura&&side.value==='team'?e.target:e.source))return false
    if(filter==='boss'||filter==='adds'){
     if(model.bosses.has(e[targetKey])!==(filter==='boss'))return false
    }else if(filter&&e[targetKey]!==filter)return false
   }
   return !q||[e.spell,e.spellId,e.extra,e.extraId,e.pet,model.label(e.source),model.label(e.target)].join(' ').toLowerCase().includes(q)
  })
  const offsets=[...output.querySelectorAll('.raScroll,.raTracks')].map(el=>[el.scrollLeft,el.scrollTop])
  cursor(lo,hi)
  observer.disconnect()
  const legacy=!data.analysis&&type!=='playerCasts'&&type!=='bossCasts'
  const message=legacy?'这场旧回放尚无该项明细，请在团队总览补录原始 CombatLog。':'当前时段没有匹配记录，可切换全场或清除筛选。'
  const effects=type==='bossCasts'?bossEffects(lo,hi,q,filter):''
  const content=!events.length?effects?'':`<p class="raEmpty">${message}</p>`:aura?auraTable(events,lo,hi):enemyCasts||type.endsWith('Casts')?castTable(events,lo,hi):control?controlTable(events):amounts(events,lo,hi)
  output.innerHTML=phaseBar()+content+effects
  output.querySelectorAll('.raScroll,.raTracks').forEach((el,i)=>{if(offsets[i])el.scrollTo(...offsets[i])})
  output.querySelectorAll('[data-spell-id]').forEach(box=>observer.observe(box))
 }
 root.onclick=e=>{
  const b=e.target.closest('button')
  if(!b)return
  if(b.dataset.tab){
   change(b.dataset.tab)
   if(type==='summary'&&!boards.hidden)root.dispatchEvent(new Event('overview'))
   return
  }
  if(b.dataset.range){range(...b.dataset.range.split(',').map(Number));return}
  if(b.dataset.seek!=null){
   seek(+b.dataset.seek)
   const map=document.querySelector('#rpCanvas')
   if(map.getBoundingClientRect().bottom<80)map.scrollIntoView({block:'center'})
   return
  }
  if(b.dataset.expand!=null){expanded=expanded===b.dataset.expand?'':b.dataset.expand;details=60}
  if(b.dataset.more==='1')details+=60
  if(b.dataset.more==='0')limit+=60
  if(b.classList.contains('raClear')){select(null);configure()}
  render()
 }
 person.onchange=()=>{select(data.players.find(u=>u.id===person.value)||null);render()}
 side.onchange=phase.onchange=target.onchange=query.oninput=()=>{expanded='';limit=60;render()}
 root.onpointerdown=()=>{hold=true}
 window.addEventListener('pointerup',()=>{hold=false})
 window.addEventListener('pointercancel',()=>{hold=false})
 let markerTimer
 const marker=document.createElement('div')
 marker.className='raMarker';marker.hidden=true;root.append(marker)
 function hideMarker(){clearTimeout(markerTimer);marker.hidden=true}
 root.onpointerover=e=>{
  hideMarker()
  if(e.target.dataset.clock){
   const el=e.target
   markerTimer=setTimeout(()=>{
    if(!el.isConnected||!el.matches(':hover'))return
    const rect=el.getBoundingClientRect()
    marker.textContent=el.dataset.clock
    marker.hidden=false
    marker.style.top=Math.max(4,rect.top-36)+'px'
    marker.style.left=limits(rect.left,4,innerWidth-marker.offsetWidth-6)+'px'
   },1000)
  }
  if(e.pointerType==='touch')return
  hover=e.target.closest('.raSkill,.raTick')
  scheduleSpell(hover)
 }
 root.onpointerleave=()=>{hover=null;hideSpell();hideMarker()}
 root.onfocusout=hideSpell
 root.onfocusin=e=>{const el=e.target.closest('button')?.querySelector('.raSkill');if(el)scheduleSpell(el)}
 return {load,clear,update}
}
