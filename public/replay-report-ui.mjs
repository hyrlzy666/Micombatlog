import {attempt,benchmark,fightReport} from './replay-report.mjs'
import {checkConsumables} from './replay-stats.mjs'

const num=v=>v==null?'—':Math.round(v).toLocaleString('zh-CN')
const pct=(a,b=1)=>a==null||!b?'—':(100*a/b).toFixed(1)+'%'
const seconds=ms=>ms<1000?ms+' 毫秒':(ms/1000).toFixed(2)+' 秒'
const badge=(label,value,sub='')=>`<div><small>${label}</small><strong>${value}</strong><small>${sub}</small></div>`
const empty=msg=>`<div class="rrEmpty">${msg}</div>`
const box=(title,body)=>`<section class="rrBox"><h4>${title}</h4>${body}</section>`
const table=(heads,rows)=>`<div class="rrScroll"><table><thead><tr>${heads.map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`
const row=(cells,active=false)=>`<tr class="${active?'rrSelected':''}">${cells.map(c=>'<td>'+c+'</td>').join('')}</tr>`
const axes=['伤害输出','有效治疗','承受伤害']
export function setupReport(root,{esc,clock,classes,seek,select,changePull,spellIcon,fillIcon,scheduleSpell,hideSpell}){
 root.innerHTML=`<link rel="stylesheet" href="/replay-report.css">
 <div class="rrHead"><h2>复盘报告</h2><small></small>
 <div class="rrModes"><button data-report="personal" aria-expanded="false">个人表现</button><button data-report="wipe" aria-expanded="false">灭团分析</button></div>
 <button class="rrSave">导出报告 ↓</button></div><div class="rrBody" hidden></div><div class="rrStatus" role="status" hidden></div>`
 const $=s=>root.querySelector(s),body=$('.rrBody'),status=$('.rrStatus')
 let mode='',ctx,report,actor,chosenName,sort='damage',serial=0,offline=false
 const cache=new Map()
 const observer=new IntersectionObserver(entries=>{
  for(const {target,isIntersecting} of entries)if(isIntersecting&&target.isConnected){
   observer.unobserve(target);fillIcon(target)
  }
 },{rootMargin:'60px'})
 const jump=(t,title,id='')=>offline?title:`<button class="rrJump" data-jump="${t}" data-focus="${esc(id)}">${title}</button>`
 const precise=t=>clock(t)+'.'+String(t%1000).padStart(3,'0')
 const name=p=>`<span style="color:${classes[p.unit.classKey]?.[1]||'#dce6f0'}">${esc(p.label)}</span>`
 function skill(e){
  if(!e?.spell)return '未记录'
  const title=esc((e.pet?e.pet+' · ':'')+e.spell)
  if(offline||!e.spellId)return title
  return `<span class="rrSpell" data-spell-name="${esc(e.spell)}">${spellIcon({...e,spellId:Number(e.spellId)})}${title}</span>`
 }
 function bars(events,total,k){
  if(total==null)return empty('本场缺少明细')
  if(!events.length||!total)return empty('本场没有相关记录')
  return events.map(e=>`<div class="rrSkill rrTone${k}"><div>${jump(e.t,skill(e))}<span>${num(e.amount)} · ${pct(e.amount,total)}</span></div><i style="width:${Math.min(100,100*e.amount/total)}%"></i></div>`).join('')
 }
 function loss(d){
  const summary=`<time>${precise(d.t)}</time><b>${esc(d.name)}</b><span>${esc(d.hit?.spell||'无近期伤害')}</span><span class="rrHarm">−${d.recent.length?num(d.incoming):'—'}</span><span class="rrGood">+${d.recent.length?num(d.received):'—'}</span>`
  const recent=d.recent.map(e=>row([jump(e.t,((e.t-d.t)/1000).toFixed(3)+'s',d.id),esc(e.source||'未知'),skill(e),
   `<span class="${e.heal?'rrGood':'rrHarm'}">${e.absorb?'吸收 ':e.heal?'+':'−'}${num(Math.max(0,e.amount-(e.excess||0)))}</span>`,num(e.hp)]))
  return `<details class="rrLoss"><summary>${summary}</summary><div class="rrDetail">
  <div class="rrLine">${offline?'':jump(Math.max(0,d.t-10000),'回看前 10 秒',d.id)}${jump(d.t,'死亡时刻 '+precise(d.t),d.id)}
  <small>吸收 ${report.absorbs?num(d.shields):'未记录'} · 最后受击 ${d.hit?('距死亡 '+(d.t-d.hit.t)+' 毫秒'):'未知'}</small></div>
  ${recent.length?table(['相对时间','来源','技能','有效量','剩余生命'],recent):empty('没有记录到死亡前的事件')}</div></details>`
 }
 function losses(items){
  return box('死亡回顾 <small>展开查看前 10 秒 · 红色为承伤，绿色为有效治疗</small>',
   items.length?items.map(loss).join(''):empty('没有死亡记录'))
 }
 function roster(){
  const columns={damage:'DPS',healing:'HPS',taken:'承伤',interrupts:'打断',dispels:'驱散',deaths:'死亡'}
  const heads=Object.entries(columns).map(([key,label])=>offline?label:`<button data-sort="${key}">${label}${sort===key?' ↓':''}</button>`)
  const persons=[...report.persons].sort((a,b)=>(b[sort]??-1)-(a[sort]??-1))
  return box('全团表现 <small>全场均值 · '+persons.length+' 人</small>',table(['团员',...heads],persons.map(p=>row([
   offline?name(p):`<button data-person="${esc(p.id)}">${name(p)}</button>`,num(p.dps),num(p.hps),num(p.taken),
   report.analysis?p.interrupts:'—',report.analysis?p.dispels:'—',p.deaths],!offline&&actor===p))))
 }
 function baseline(p){
  const samples=ctx.attempts.filter(a=>a!==ctx.pull&&cache.has(a)).map(a=>cache.get(a))
  const ref=benchmark(samples,p)
  if(!ref)return ''
  function delta(v,n){
   if(!n)return '基准为 0'
   const diff=(v-n)*100/n
   return Math.abs(diff)<.05?'持平':(diff>0?'高 ':'低 ')+Math.abs(diff).toFixed(1)+'%'
  }
  return '<div class="rrBaseline">同首领其他 '+ref.count+' 场个人中位数　DPS '+num(ref.dps)+'（本场'+delta(p.dps,ref.dps)+'）　HPS '+num(ref.hps)+'（本场'+delta(p.hps,ref.hps)+'）</div>'
 }
 function personal(p){
  if(!p)return empty('本场没有团员记录')
  const cons=checkConsumables(p.unit)
  const uses=cons.uses.flat().sort((a,b)=>a.t-b.t)
  const missing=(cons.checks||[]).filter(([_,ok])=>ok===false).map(([label])=>esc(label))
  const events=[...p.controls,...uses].sort((a,b)=>a.t-b.t)
  const prep=cons.cells[0][5]===true?'已匹配开战消耗品预设':missing.length?'预设未匹配 · '+missing.join('、'):'开战预设信息不足'
  const over=p.healing==null?'—':pct(p.over,p.healing+p.over)
  const top=`<div class="rrMetrics">${badge('伤害 · DPS',num(p.dps),num(p.damage)+' · 全团 '+pct(p.damage,report.totalDamage))}
   ${badge('有效治疗 · HPS',num(p.hps),num(p.healing)+' · 全团 '+pct(p.healing,report.totalHealing))}
   ${badge('承受伤害',num(p.taken),p.peak?'单次峰值 '+num(p.peak.amount):'缺少受击记录')}
   ${badge('死亡次数',p.deaths,p.losses.length?'首次 '+clock(p.losses[0].t):'本场无死亡记录')}</div>`
  const peak=p.peak?jump(p.peak.t,clock(p.peak.t)+' '+esc(p.peak.spell)+' · '+num(p.peak.amount),p.id):'—'
  const actions=events.map(e=>jump(e.t,clock(e.t)+' '+esc(e.action==='施放'?'使用':e.action)+' '+skill(e)+(e.extra?' → '+esc(e.extra):''),p.id))
  const marks=p.assigned.map(c=>row([jump(c.t,precise(c.t),p.id),skill(c),c.end==null?'未见移除':seconds(c.end-c.t),
   c.dispel?esc(c.dispel):'—']))
  return top+'<div class="rrReference">'+baseline(p)+'</div>'+`<div class="rrColumns">${[p.attacks,p.heals,p.hits].map((a,k)=>box(axes[k]+' <small>前 5 项</small>',bars(a,[p.damage,p.healing,p.taken][k],k))).join('')}</div>`+
   box('战斗细节',`<div class="rrNotes"><div>成功施法 ${p.casts} 次 · 打断 ${report.analysis?p.interrupts:'—'} 次 · 驱散及偷取 ${report.analysis?p.dispels:'—'} 次 · 过量治疗率 ${over} · 护盾吸收 ${report.absorbs?num(p.absorb):'—'} · 宠物伤害 ${report.pets?num(p.pet):'—'}</div>
   <div>主要敌人伤害 ${num(p.bossDamage)}（占个人输出 ${pct(p.bossDamage,p.damage)}） · 最大单次承伤　${peak}</div><div>${prep} · 战中消耗品 ${uses.length} 次</div></div>
   ${actions.length?'<div class="rrActions">'+actions.join('')+'</div>':''}`)+
   (marks.length?box('机制点名 <small>已识别 '+marks.length+' 次</small>',table(['时间','技能','持续时间','驱散者'],marks)):'')+losses(p.losses)
 }

 function wipe(){
  const {summary:s,wave,deaths,start,end,pressure,incoming,timeline}=report,first=deaths[0],shared=wave?.shared
  const result=s.result==='击杀'?'击杀复盘':s.result==='未击杀'?'未击杀复盘':'日志未结束'
  const focus=wave?'集中减员':first?'首次减员':'战斗末段'
  const highlight=wave?
   `${precise(wave.start)} 起，${wave.end===wave.start?'同时':seconds(wave.end-wave.start)+'内'}有 ${wave.size} 人死亡。${shared?'其中 '+shared.count+' 人最后一次受击为「'+esc(shared.spell)+'」。':''}`:
   first?esc(first.name)+' 于 '+precise(first.t)+' 首次死亡，未出现 5 秒内多人死亡。':'没有死亡记录。'
  const advice=wave?'先回看减员前的首领施法，再展开死亡记录核对承伤和治疗。':first?'可展开死亡记录检查受击和治疗。':s.result==='未击杀'?'日志可能包含重置或脱战。':''
  const events=timeline.map(e=>row([jump(e.t,precise(e.t),e.id),esc(e.who),
   e.id?'<span class="rrHarm">死亡</span>':e.action,skill(e)]))
  const hp=s.low==null?'无单一首领样本':'最低记录血量'
  return `<div class="rrMetrics">${badge(result,clock(s.duration),s.players.length+' 人参战')}
   ${badge('首领血量',pct(s.low),hp)}
   ${badge('首次减员',first?jump(first.t,clock(first.t),first.id):'—',first?esc(first.name):'无记录')}
   ${badge('死亡人数',s.dead+' / '+s.players.length,'共 '+s.count+' 次死亡')}</div>
   <div class="rrCallout"><div><b>${focus}</b>　${highlight}${advice}</div>${offline?'':jump(start,'回看 '+clock(start)+' ↗')}</div>
   <div class="rrPair">${box(focus+'附近事件 <small>'+clock(start)+' – '+clock(end)+'</small>',
    events.length?table(['时间','角色','事件','技能 / 最后受击'],events):empty('这段时间未记录到首领施法或死亡'))}
    ${box('同期承伤 <small>合计 '+num(incoming)+'</small>',bars(pressure,incoming,2))}</div>`+losses(deaths)
 }
 function compare(){
  const {attempts,pull}=ctx
  if(attempts.length<2)return ''
  const personalMode=mode==='personal'&&actor&&!offline
  const rows=attempts.map((a,i)=>{
   const s=cache.get(a)
   const p=s?.players.find(p=>p.name===actor?.name)
   const go=offline||a===pull?'第 '+(i+1)+' 次':`<button data-attempt="${i}">第 ${i+1} 次 ↗</button>`
   return row([go,esc(a.result),clock(a.duration),pct(s?.low),s?s.dead+' 人':'—',
    !s?'未载入':s.first?clock(s.first.t)+' '+esc(s.first.name)+' · '+esc(s.first.spell||'未知'):'无死亡',
    ...personalMode?[num(p?.dps),num(p?.hps),num(p?.deaths)]:[]],a===pull)
  })
  const missing=attempts.filter(a=>!cache.has(a)).length
  const loaded=attempts.map(a=>cache.get(a)).filter(Boolean)
  const lowest=loaded.filter(s=>s.low!=null).sort((a,b)=>a.low-b.low)[0]
  const freq=new Map()
  for(const s of loaded)if(s.first?.spell)freq.set(s.first.spell,(freq.get(s.first.spell)||0)+1)
  const repeat=[...freq].sort((a,b)=>b[1]-a[1])[0]
  const summary=loaded.length>1?'<div class="rrBaseline">已载入 '+loaded.length+' 场'+
   (lowest?'　最低首领血量 '+pct(lowest.low)+'（第 '+(attempts.findIndex(a=>cache.get(a)===lowest)+1)+' 次）':'')+
   (repeat?.[1]>1?'　有 '+repeat[1]+' 场首位死亡者的最后受击为「'+esc(repeat[0])+'」':'')+'</div>':''
  const action=offline||!missing?'':`<button class="rrCompare" ${ctx.busy?'disabled':''}>${ctx.busy?'正在分析…':'载入其余 '+missing+' 场'}</button>`
  return box('同首领对比 <small>'+attempts.length+' 次尝试'+(personalMode?' · '+esc(actor.label):'')+'</small> '+action,
   summary+table(['场次','结果','时长','最低血量','死亡','首位死亡 · 最后受击',...personalMode?['DPS','HPS','个人死亡']:[]],rows))
 }
 function notes(){
  return '<p class="rrFoot">全场统计，独立于播放进度和曲线选区。DPS 与 HPS 按整场时长计算。承伤扣除过量伤害，治疗扣除过量治疗。'+
   (report.absorbs?'有效治疗包含实际吸收。':'旧记录缺少吸收明细。')+(report.pets?'宠物计入主人。':'旧记录可能缺少宠物数据。')+
   '集中减员取 5 秒内死亡人数最多的首个窗口，同一人只计一次。最后受击只看死亡前 3 秒，无法单独确认死因。未击杀也可能是主动重置。'+
   (report.analysis?'':'本场缺少承伤及控制明细，可补录原日志。')+'</p>'
 }
 function render(){
  observer.disconnect()
  body.hidden=!mode
  for(const b of root.querySelectorAll('[data-report]'))b.setAttribute('aria-expanded',String(b.dataset.report===mode))
  if(!mode){body.replaceChildren();return}
  let picker=''
  if(mode==='personal'&&actor){
   picker=`<div class="rrPicker"><label>查看团员 <select aria-label="个人表现团员">${report.persons.map(p=>
    `<option value="${esc(p.id)}" ${actor===p?'selected':''}>${esc(p.label)}</option>`).join('')}</select></label>
    <span>${name(actor)} · ${classes[actor.unit.classKey]?.[0]||'未知职业'}</span></div>`
  }
  body.innerHTML=picker+(mode==='personal'?personal(actor)+roster():wipe())+compare()+notes()
  for(const el of body.querySelectorAll('[data-spell-id]'))observer.observe(el)
 }
 function notify(msg){
  status.hidden=!msg;status.textContent=msg
 }
 async function compareAll(){
  const current=ctx,request=serial
  if(current.busy)return
  current.busy=true;notify('');render()
  let failed=0
  for(const a of current.attempts){
   if(cache.has(a))continue
   try{
    const data=await current.read(a)
    if(request!==serial)return
    cache.set(a,attempt(data,a))
   }catch{failed++}
   if(request!==serial)return
  }
  current.busy=false
  if(failed)notify(failed+' 场暂时无法读取，可以重试。')
  if(mode){
   if(mode==='personal'&&actor&&$('.rrReference'))$('.rrReference').innerHTML=baseline(actor)
   const b=body.querySelector('.rrCompare')
   if(b)b.closest('.rrBox').outerHTML=compare()
  }
 }

 async function download(){
  const request=serial
  notify('')
  try{
   const response=await fetch('/replay-report.css')
   if(!response.ok)throw Error()
   const css=await response.text()
   if(request!==serial)return
   offline=true
   const {pull,attempts}=ctx
   const title=esc(pull.boss)+' · 第 '+(attempts.indexOf(pull)+1)+' 次 · '+esc(pull.stamp)
   const persons=report.persons.map(p=>`<details class="rrPlayer" ${p===actor?'open':''}><summary>${name(p)}　DPS ${num(p.dps)} · HPS ${num(p.hps)}</summary>${personal(p)}</details>`)
   const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
   <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
   <title>${title} · 复盘报告</title><style>${css}</style><body class="rrOffline"><main class="rr">
   <h1>${title}</h1><h2>战斗结果与减员分析</h2>${wipe()}${compare()}${roster()}
   <h2>个人表现</h2>${persons.join('')}${notes()}</main></body></html>`
   const a=document.createElement('a')
   a.href=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}))
   a.download=('复盘报告-'+pull.boss+'-'+pull.stamp).replace(/[\\/:*?"<>|]/g,'-')+'.html'
   a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
   notify('已生成全团离线报告，包含团员名称及已载入的场次对比。')
  }catch{notify('导出失败，请检查本机服务后重试。')}
  finally{offline=false}
 }
 function sync(unit){
  if(!ctx||!unit?.player)return
  const next=report.persons.find(p=>p.id===unit.id)
  if(next&&next!==actor){
   actor=next;chosenName=next.name
   if(mode==='personal')render()
  }
 }
 function choose(id){
  const p=report.persons.find(p=>p.id===id)
  if(p)select(p.unit)
 }
 root.onchange=e=>{if(e.target.matches('.rrPicker select'))choose(e.target.value)}
 root.onpointerover=e=>{if(e.pointerType!=='touch')scheduleSpell(e.target.closest('[data-spell-name]'))}
 root.onpointerleave=hideSpell
 root.onclick=e=>{
  const b=e.target.closest('button')
  if(!b||!ctx)return
  const d=b.dataset
  hideSpell()
  if(d.report){mode=mode===d.report?'':d.report;render()}
  else if(d.person){choose(d.person);root.scrollIntoView({block:'start'})}
  else if(d.sort){sort=d.sort;render()}
  else if(d.jump!=null){
   if(d.focus)choose(d.focus)
   seek(+d.jump)
   document.querySelector('.rpField').scrollIntoView({block:'center'})
  }else if(d.attempt!=null)changePull(ctx.attempts[+d.attempt])
  else if(b.matches('.rrCompare'))compareAll()
  else if(b.matches('.rrSave'))download()
 }
 function load(data,pull,model,attempts,read,cues){
  serial++
  ctx={pull,attempts,read}
  report=fightReport(data,pull,model,cues)
  actor=report.persons.find(p=>p.name===chosenName)||[...report.persons].sort((a,b)=>b.damage-a.damage)[0]
  chosenName=actor?.name
  cache.set(pull,report.summary)
  $('.rrHead small').textContent=pull.boss+' · 第 '+(attempts.indexOf(pull)+1)+' 次 · '+pull.result+' · '+report.summary.dead+' 人死亡'
  notify('');render()
 }
 function clear(){
  serial++;observer.disconnect();cache.clear()
  report=actor=chosenName=ctx=null;mode=''
  body.replaceChildren();notify('')
 }
 return {load,clear,sync,cancel(){serial++}}
}
