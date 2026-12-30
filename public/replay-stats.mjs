import {classes as talentClasses} from './talent.mjs'
import {setupAnalysis} from './replay-analysis-ui.mjs'

const format=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:0})
const number=n=>format.format(n)
const decimals=new Intl.NumberFormat('zh-CN',{minimumFractionDigits:1,maximumFractionDigits:1})
const rate=n=>decimals.format(n)
const pct=(v,total)=>(total?100*v/total:0).toFixed(1)+'%'
const metrics=['伤害输出','有效治疗'],units=['DPS','HPS'],colors=['#ffa15d','#53d6b0']
const limit=(x,min,max)=>Math.min(max,Math.max(min,x))

function metricRows(u){
 return metrics.map(()=>({u,value:0,over:0,absorbed:0,pet:0,skills:new Map()}))
}
function addOutput(row,event,detail){
 const [,,value,over,spell,absorb,pet]=event
 row.value+=value;row.over+=over
 if(absorb)row.absorbed+=value
 if(pet)row.pet+=value
 if(detail){
  const label=pet?pet+' · '+spell:spell
  row.skills.set(label,(row.skills.get(label)||0)+value)
 }
}

// Equal-width time buckets keep a short final interval from exaggerating peaks.
// Adjacent selections share a boundary only once. Include events at encounter end.
export function summarize(players,duration,start=0,end=duration,selected=null,interval=3000){
 const span=end-start
 const count=Math.max(1,Math.min(1200,Math.round(span/interval)))
 const step=span/count,series=[Array(count).fill(0),Array(count).fill(0)]
 const rows=[[],[]],total=[0,0],team=[0,0]
 for(const u of players){
  const pair=metricRows(u)
  for(const event of u.output||[]){
   const [t,k,value]=event
   if(t<start)continue
   if(t>end||t===end&&end!==duration)break
   addOutput(pair[k],event,selected===u)
   team[k]+=value
   if(!selected||selected===u){
    total[k]+=value
    series[k][Math.min(count-1,Math.floor((t-start)/step))]+=value
   }
  }
  pair.forEach((row,k)=>{if(row.value||row.over)rows[k].push(row)})
 }
 for(const list of rows)list.sort((a,b)=>b.value-a.value)
 for(const points of series)for(let i=0;i<count;i++)points[i]*=1000/step
 return {start,end,step,span,series,rows,total,team}
}

const elapsedRate=(value,ms)=>ms>0?value*1000/ms:0

// A zoom changes the visible samples, but every live average starts at pull.
export function cumulativeSeries(players,start,end,selected=null,interval=3000){
 const span=end-start
 const count=Math.max(1,Math.min(1200,Math.ceil(span/interval)))
 const series=metrics.map(()=>Array(count+1).fill(0))
 for(const u of players){
  if(selected&&selected!==u)continue
  for(const [t,k,value] of u.output||[]){
   if(t>end)break
   const i=t<=start?0:Math.ceil((t-start)*count/span)
   series[k][i]+=value
  }
 }
 for(const points of series){
  let sum=0
  for(let i=0;i<=count;i++){
   sum+=points[i]
   points[i]=elapsedRate(sum,start+i*span/count)
  }
 }
 return series
}

export function liveSummary(players,now,selected=null){
 const rows=[[],[]],team=[0,0],rates=[0,0]
 for(const u of players){
  const pair=metricRows(u)
  for(const event of u.output||[]){
   const [t,k]=event
   if(t>now)break
   addOutput(pair[k],event,selected===u)
  }
  pair.forEach((row,k)=>{
   if(!row.value&&!row.over)return
   row.rate=elapsedRate(row.value,now)
   team[k]+=row.value
   if(selected===u)rates[k]=row.rate
   rows[k].push(row)
  })
 }
 for(const list of rows)list.sort((a,b)=>b.rate-a.rate||b.value-a.value)
 const teamRates=team.map(value=>elapsedRate(value,now))
 return {rows,team,rates:selected?rates:teamRates,teamRates,start:0,end:now,span:now}
}

export function setupStats(root,options){
 const {esc,clock,seek,select,classes}=options
 root.innerHTML=`<section class="panel rsChart">
  <div class="rsBar">
   <h2><button class="rsHeading" type="button" aria-pressed="false">战斗统计</button></h2>
   <div class="rsModes" role="group" aria-label="统计模式">
    <button class="rsLive" type="button" aria-pressed="false"><i></i>实时</button>
    <button class="rsFull" type="button" aria-pressed="true">全场</button>
   </div>
   <button class="rsPerson" hidden></button>
   <div class="rsLegend">${metrics.map((label,k)=>`<button data-metric="${k}" style="--line:${colors[k]}" aria-pressed="true"><i></i>${label} <strong></strong></button>`).join('')}</div>
   <select aria-label="统计间隔"><option value="1000">1 秒</option><option value="3000" selected>3 秒</option><option value="5000">5 秒</option><option value="10000">10 秒</option></select>
   <button class="rsReset small" hidden>重置区间</button>
  </div>
  <div class="rsPlot">
   <svg role="img" aria-label="每秒伤害与有效治疗趋势"></svg>
   <div class="rsHit" role="slider" aria-label="点击定位战斗时间，左右键调整" tabindex="0" aria-valuemin="0">
    <div class="rsCursor"><span></span></div><div class="rsBrush" hidden></div><div class="rsGuide" hidden></div><div class="rsTip" hidden></div>
   </div>
  </div>
  <div class="rsInfo"><span></span><small>点击曲线查看实时数据 · 拖选区间放大 · 点击团员查看技能</small></div>
 </section>
 <section class="panel raPanel"></section>
 <div class="rsBoards"></div>
 <p class="rsRule"><span></span>对怪物的伤害扣除过量伤害，对玩家的治疗扣除过量治疗。<span class="rsPetRule"></span><span class="rsAbsorbRule"></span></p>
 <div class="rsMissing panel" hidden>这场旧回放没有伤害和治疗明细。可在团队总览补录原战斗日志，或用临时预览查看。</div>`
 const $=s=>root.querySelector(s),plot=$('.rsPlot'),hit=$('.rsHit'),svg=$('svg'),cursor=$('.rsCursor')
 const guide=$('.rsGuide'),tip=$('.rsTip'),brush=$('.rsBrush'),reset=$('.rsReset'),person=$('.rsPerson')
 const boards=$('.rsBoards'),interval=$('select'),buttons=[...root.querySelectorAll('[data-metric]')]
 const analysis=setupAnalysis($('.raPanel'),{...options,knownBuffs,range:(a,b)=>{
  if(a>=b)return
  start=a;end=b;setLive(false);seek(a)
 }})
 const heading=$('.rsHeading'),liveButton=$('.rsLive'),fullButton=$('.rsFull')
 let live=false,lastTick=-1,lastPaint=0,pressed=false,includesAbsorbs=false
 let players,duration,start,end,selected,stats,drag,now=0,timer,active=false
 const enabled=[true,true]
 function clearHover(){
  clearTimeout(timer);tip.hidden=guide.hidden=true
 }
 function clearDrag(){drag=null;brush.hidden=true;clearHover()}
 function load(data,pull){
  clearDrag();players=data.players;duration=pull.duration
  start=now=0;end=duration;selected=null;pressed=false
  active=players.some(u=>Array.isArray(u.output))
  includesAbsorbs=!!data.includesAbsorbs
  $('.rsPetRule').textContent=data.includesPets?'宠物和召唤物的贡献已计入主人，点击团员查看明细。':'此旧回放未统计宠物，可从团队总览补录原日志。'
  $('.rsAbsorbRule').textContent=includesAbsorbs?'护盾按实际吸收时间计入施盾者的有效治疗。过量率为过量治疗占有效治疗与过量治疗之和的比例。':'此旧回放未统计护盾吸收，可从团队总览补录原日志。'
  $('.rsMissing').hidden=active
  $('.rsChart').hidden=boards.hidden=$('.rsRule').hidden=!active
  const model=analysis.load(data,pull)
  if(active)render()
  return model
 }
 function update(t,chosen,playing=false){
  analysis.update(t,chosen?.player?chosen:null,live,start,end,playing)
  if(!active)return
  now=t
  const next=chosen?.player?chosen:null
  if(next!==selected){selected=next;render()}
  if(live&&t!==lastTick&&!pressed&&(!playing||t<lastTick||t===duration||performance.now()-lastPaint>=200))paintNumbers()
  const x=(t-start)/(end-start)
  cursor.hidden=x<0||x>1
  cursor.style.left=x*100+'%'
  cursor.firstElementChild.textContent=clock(t)
  cursor.firstElementChild.style.transform='translateX('+(-100*x)+'%)'
  hit.setAttribute('aria-valuenow',Math.round(limit(t,start,end)/1000))
 }
 function render(){
  clearDrag()
  stats=live?{span:end-start,series:cumulativeSeries(players,start,end,selected,+interval.value)}
            :summarize(players,duration,start,end,selected,+interval.value)
  interval.setAttribute('aria-label',live?'曲线采样间隔':'统计间隔')
  for(const option of interval.options)option.textContent=(+option.value/1000)+(live?' 秒采样':' 秒')
  reset.hidden=start===0&&end===duration
  person.hidden=!selected
  person.textContent=selected?selected.label+' ×':''
  person.setAttribute('aria-label','返回全团统计')
  liveButton.setAttribute('aria-pressed',String(live))
  heading.setAttribute('aria-pressed',String(live))
  fullButton.setAttribute('aria-pressed',String(!live))
  fullButton.textContent=reset.hidden?'全场':'选区'
  $('.rsRule span').textContent=live?'实时 DPS 和有效 HPS 分别用开战至当前的累计伤害和有效治疗量除以已过战斗秒数。采样间隔只影响曲线。':'按所选时段计算均值。'
  hit.setAttribute('aria-valuemin',Math.round(start/1000))
  hit.setAttribute('aria-valuemax',Math.round(end/1000))
  paintNumbers()
  chart()
 }
 function paintNumbers(){
  const view=live?liveSummary(players,now,selected):stats
  lastTick=now;lastPaint=performance.now()
  buttons.forEach((b,k)=>b.querySelector('strong').textContent=rate(live?view.rates[k]:view.total[k]*1000/view.span)+' '+units[k])
  $('.rsInfo span').textContent=(selected?selected.label:'全团')+' · '+(live?'开战至 '+clock(now)+' · '+(view.span/1000).toFixed(1)+' 秒':clock(start)+' – '+clock(end)+' · '+(stats.span/1000).toFixed(1)+' 秒')
  if(boards.hidden)return
  const focus=document.activeElement
  const focused=boards.contains(focus)&&focus.dataset.index
  const side=focused&&focus.closest('.rsBoard1')?1:0
  boards.innerHTML=metrics.map((label,k)=>board(label,k,view)).join('')
  if(focused)boards.querySelector('.rsBoard'+side+' [data-index="'+focused+'"]')?.focus({preventScroll:true})
 }
 function board(label,k,view){
  const list=view.rows[k],max=Math.max(1,...list.map(r=>r.value)),total=view.team[k]
  const absorbed=k&&includesAbsorbs?list.reduce((n,row)=>n+row.absorbed,0):null
  const pets=list.reduce((n,row)=>n+row.pet,0)
  const row=({u,value,over,absorbed,pet,skills,rate:current},i)=>{
   const cls=classes[u.classKey],chosen=u===selected
   const split=chosen&&pet?'<div class="rsPet">本人 '+number(value-pet)+' · 宠物及召唤物 '+number(pet)+'（'+pct(pet,value)+'）</div>':''
   const detail=chosen?[...skills].sort((a,b)=>b[1]-a[1]).map(([spell,n])=>
    `<div class="rsSpell"><span>${esc(spell)}</span><span>${pct(n,value)}</span><b>${number(n)}</b></div>`).join(''):''
   return `<button class="rsRow" data-index="${players.indexOf(u)}" aria-pressed="${chosen}" style="--class:${u.color}">
    <span>${i+1}</span>
    <span class="rsName">${cls?`<img src="/classes/${u.classKey}.jpg" alt="${cls[0]}">`:''}<b>${esc(u.label)}</b></span>
    <span class="rsAmount"><i style="width:${100*value/max}%"></i><span>${pct(value,total)}</span><b>${number(value)}</b></span>
    ${k?`<span class="rsAbsorb">${includesAbsorbs?number(absorbed):'—'}</span><span>${pct(over,value+over)}</span>`:''}<strong>${rate(live?current:value*1000/view.span)}</strong>
   </button>${detail?`<div class="rsSkills">${split}${detail}</div>`:''}`
  }
  return `<section class="panel rsBoard rsBoard${k}" style="--line:${colors[k]}">
   <div class="rsTitle"><h3>${label}</h3>${pets?`<small class="rsPet">其中宠物及召唤物 ${number(pets)}</small>`:''}${absorbed!=null?`<small class="rsAbsorb">其中吸收 ${number(absorbed)}</small>`:''}<span>${live?'累计 ':''}${number(total)} <b>${rate(live?view.teamRates[k]:total*1000/view.span)} ${units[k]}</b></span></div>
   <div class="rsRow rsLabels"><span>#</span><span>团员</span><span>占比 / ${k?'治疗量':'伤害量'}</span>${k?'<span class="rsAbsorb">其中吸收</span><span>过量</span>':''}<span>${live?'实时 ':''}${units[k]}</span></div>
   ${list.map(row).join('')||'<p class="rsEmpty">该时段无'+label+'记录</p>'}
  </section>`
 }
 function chart(){
  if(!active||!plot.clientWidth)return
  const w=hit.clientWidth,h=hit.clientHeight,x0=hit.offsetLeft,y0=hit.offsetTop
  if(w<1)return
  const high=Math.max(1,...stats.series.flatMap((a,k)=>enabled[k]?a:[]))
  const scale=10**Math.floor(Math.log10(high/4))
  const tick=Math.ceil(high/4/scale)*scale
  const y=n=>y0+h-n*h/(tick*4)
  const target=stats.span/Math.max(2,Math.floor(w/86))
  const spacing=[1000,2000,5000,10000,15000,20000,30000,60000,90000,120000,180000,300000,600000,900000,1800000,3600000].find(n=>n>=target)||Math.ceil(target/3600000)*3600000
  const ticks=[start]
  for(let t=Math.floor(start/spacing+1)*spacing;t<end;t+=spacing){
   if(Math.min(t-start,end-t)*w/stats.span>=50)ticks.push(t)
  }
  ticks.push(end)
  let html=''
  for(let i=0;i<=4;i++){
   const v=i*tick
   html+=`<path d="M${x0} ${y(v)}h${w}" stroke="#303b4c"/><text x="${x0-9}" y="${y(v)+4}" text-anchor="end">${v>=1000?v/1000+'k':v}</text>`
  }
  for(const t of ticks){
   const x=x0+w*(t-start)/stats.span
   html+=`<text x="${x}" y="${y0+h+21}" text-anchor="${t===start?'start':t===end?'end':'middle'}">${clock(t)}</text>`
  }
  stats.series.forEach((values,k)=>{
   if(!enabled[k])return
   const path=`M${x0} ${y(values[0])}`+values.map((v,i)=>` L${x0+w*(live?i/(values.length-1):(i+.5)/values.length)} ${y(v)}`).join('')+` L${x0+w} ${y(values.at(-1))}`
   html+=`<defs><linearGradient id="rsFill${k}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${colors[k]}" stop-opacity=".3"/><stop offset="1" stop-color="${colors[k]}" stop-opacity=".02"/></linearGradient></defs>
   <path d="${path} V${y0+h}H${x0}Z" fill="url(#rsFill${k})"/><path d="${path}" stroke="${colors[k]}" stroke-width="2" stroke-linejoin="round" fill="none"/>`
  })
  svg.innerHTML=html
 }
 const fraction=e=>limit((e.clientX-hit.getBoundingClientRect().left)/hit.clientWidth,0,1)
 const time=x=>Math.round(start+stats.span*x)
 hit.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return
  clearHover();drag=fraction(e);hit.setPointerCapture(e.pointerId)
 }
 hit.onpointermove=e=>{
  if(!e.isPrimary)return
  const x=fraction(e)
  if(drag!=null){
   brush.hidden=false;brush.style.left=Math.min(x,drag)*100+'%';brush.style.width=Math.abs(x-drag)*100+'%'
   return
  }
  if(e.pointerType!=='mouse')return
  if(guide.hidden){
   guide.hidden=false
   timer=setTimeout(()=>{tip.hidden=false;showTip()},1000)
  }
  guide.style.left=x*100+'%'
  tip.style.left=x*100+'%';tip.style.transform='translateX('+(-100*x)+'%)'
  if(!tip.hidden)showTip()
 }
 function showTip(){
  const x=parseFloat(guide.style.left)/100
  if(live){
   const data=liveSummary(players,time(x),selected)
   tip.innerHTML='<b>开战至 '+clock(data.end)+'</b>'+data.rates.map((v,k)=>`<div style="color:${colors[k]}">${units[k]}　${rate(v)}</div>`).join('')
   return
  }
  const i=Math.min(stats.series[0].length-1,Math.floor(x*stats.series[0].length))
  tip.innerHTML='<b>'+clock(start+i*stats.step)+' – '+clock(start+(i+1)*stats.step)+'</b>'+stats.series.map((a,k)=>enabled[k]?`<div style="color:${colors[k]}">${units[k]}　${rate(a[i])}</div>`:'').join('')
 }
 hit.onpointerleave=clearHover
 hit.onpointercancel=clearDrag
 hit.onpointerup=e=>{
  if(!e.isPrimary||drag==null)return
  const x=fraction(e),a=time(Math.min(drag,x)),b=time(Math.max(drag,x)),px=Math.abs(x-drag)*hit.clientWidth
  clearDrag()
  if(px<6||b-a<1000)return seekLive(time(x))
  live=false;start=a;end=b;render();update(now,selected)
 }
 hit.onkeydown=e=>{
  if(e.key==='Escape')return reset.click()
  if(!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return
  e.preventDefault()
  seekLive(e.key==='Home'?start:e.key==='End'?end:limit(now+(e.key==='ArrowLeft'?-1000:1000),start,end))
 }
 function setLive(on){
  live=on;render();update(now,selected)
 }
 $('.raPanel').addEventListener('overview',paintNumbers)
 function seekLive(t){
  if(!live)setLive(true)
  seek(t)
 }
 heading.onclick=()=>setLive(!live)
 liveButton.onclick=()=>setLive(true)
 fullButton.onclick=()=>setLive(false)
 reset.onclick=()=>{start=0;end=duration;setLive(false)}
 interval.onchange=render
 person.onclick=()=>select(null)
 // Do not replace a rank button between pointerdown and click.
 boards.onpointerdown=()=>{pressed=true}
 window.addEventListener('pointerup',()=>{pressed=false})
 window.addEventListener('pointercancel',()=>{pressed=false})
 window.addEventListener('blur',()=>{pressed=false})
 boards.onclick=e=>{
  const button=e.target.closest('[data-index]')
  if(!button)return
  const u=players[+button.dataset.index]
  select(selected===u?null:u)
 }
 buttons.forEach((b,k)=>b.onclick=()=>{
  enabled[k]=!enabled[k]
  if(!enabled.some(Boolean))enabled[1-k]=true
  buttons.forEach((btn,i)=>btn.setAttribute('aria-pressed',String(enabled[i])))
  clearHover();chart()
 })
 new ResizeObserver(chart).observe(plot)
 function clear(){
  analysis.clear()
  clearDrag();active=false;players=selected=stats=null
  svg.replaceChildren();boards.replaceChildren()
 }
 return {load,update,clear}
}

// WoWSims Forever v1.0.136. Entries here are aura IDs, not the item IDs in
// the sim. Food uses the triggered Well Fed aura, not the initial eating spell.
const flaskNames={17626:'泰坦合剂',17627:'萃取智慧合剂',17628:'超级能量合剂',17629:'多重抗性合剂',1293740:'自然精准合剂',1293741:'自然侵攻合剂',1293742:'自然精确合剂',1293743:'自然迅捷合剂'}
const foodNames={1248420:'敏捷饱食',1248421:'智力饱食',1248422:'力量饱食',1249520:'法术饱食',1249927:'治疗饱食',1249519:'攻击强度饱食',1248406:'耐力饱食',1249926:'饮品增益'}
const elixirNames={
 2367:'初级力量',2374:'初级敏捷',2378:'初级坚韧',3219:'初级巨魔之血',3166:'智慧',3222:'次级巨魔之血',3220:'次级防御',3160:'次级敏捷',3164:'食人魔力量',3593:'次级坚韧',3223:'巨魔之血',673:'初级防御',7844:'火焰强化',8212:'增长',11328:'敏捷',11349:'防御',11371:'阿尔萨斯的礼物',11390:'奥法',11396:'强效智力',11334:'强效敏捷',11405:'强效力量',11474:'暗影之力',17038:'冬泉火酒',11348:'强效防御',17535:'先知',17538:'猫鼬',17537:'蛮力',17539:'强效奥法',21920:'冰霜强化',1310077:'神圣强化',1245244:'初级奥法',1245249:'初级威力',
 1250918:'狡诈',1250920:'密集阵',1250922:'初级牧师',1250924:'次级牧师',1250925:'牧师',1250926:'强效牧师',1250928:'坚韧',1250931:'强效坚韧',1250932:'邪恶恢复',1250940:'夜枭',1250941:'先知',1250942:'初级魔血',1250944:'次级魔血',1250948:'强效魔血',1250971:'次级奥法',1250972:'自然能量',1250974:'初级精神',1250976:'次级精神',1250978:'精神',1250979:'强效精神',1250981:'巨鲸',1250984:'力量',1250985:'凶猛',1250986:'灰熊',1250988:'次级智力',1250989:'智力'
}
const oils={40:'劣质磨刀石',13:'粗制磨刀石',14:'重磨刀石',19:'劣质砂轮',20:'粗制砂轮',21:'重砂轮',25:'暗影之油',26:'冰霜之油',483:'坚固的磨刀石',484:'坚固的砂轮',1643:'致密磨刀石',1703:'致密砂轮',2506:'元素磨刀石',2623:'初级巫师之油',2624:'初级法力之油',2625:'次级法力之油',2626:'次级巫师之油',2627:'巫师之油'}
const extras={10667:'R.O.I.D.S.',10668:'肺片鸡尾酒',10669:'厚甲蝎药粉',10692:'脑皮层混合饮料',10693:'砂囊口香糖',16322:'魂能之速',16323:'魂能之力',16329:'魂能之击',20875:'奇特的朗姆酒',22789:'戈多克绿酒',22790:'克雷格的烈酒',25804:'黑标美味朗姆酒',27652:'抗性药剂',27653:'闪避药剂',15852:'龙息红椒',1302303:'猫咪魔宠卷轴'}
const foodAuras=[19705,19710,24799,24870,25941,1225778,1225779,1225780,1248406,1248420,1248421,1248422,1248688,1249519,1249520,1249521,1249523,1249907,1249926,1249927,1294007,1319310,18124,18140,25660]
const raidBuffs=[
 ['耐力',[1243,1244,1245,2791,10937,10938,21562,21564]],
 ['野性',[1126,5232,6756,5234,8907,9884,9885,21849,21850]],
 ['智力',[1459,1460,1461,10156,10157,23028]],
 ['精神',[14752,14818,14819,27841,27681]],
 ['王者',[20217,25898]],['力量',[19740,19834,19835,19836,19837,19838,25291,25782,25916]],
 ['智慧',[19742,19850,19852,19853,19854,25290,25894,25918]]
]
const knownBuffs={...Object.fromEntries(raidBuffs.flatMap(([name,ids])=>ids.map(id=>[id,name]))),
 ...Object.fromEntries(foodAuras.map(id=>[id,'饱食'])),...flaskNames,...foodNames,...elixirNames,...extras}
const battleGroups=[
 ['爆发药水',[6612,6613,11406,17528,1251919,1251922,1251923,1251924,1251931,1251932,1251933,1251935,1251936,1251937,1251938,1251940,1251942,1251944,1251945,1251946,1251947,1251948,1252525,1252554,1252559]],
 ['恢复药水',[439,440,441,438,2024,437,2370,29236,2023,4042,11903,11387,17530,17531,17534,18832,21393,21394,21395,21396,22729,1231578,1231583,1244433,1295688,1309725,1312698,1312702]],
 ['防护药水',[2380,4941,7242,7233,7239,7245,7254,11364,17540,17544,17543,17546,17548,17545,17549,1252558]],
 ['符文 / 宝石 / 茶',[16666,27869,10052,10057,10058,9512,19199]],
 ['治疗石',[5720,5723,6263,6262,11732,23468,23469,23470,23471,23472,23473,23474,23475,23476,23477]],
 ['爆炸物',[1326475,1940,1337177,143,4054,4064,4061,4065,4066,4062,4067,4068,4069,5100,8331,12419,12421,12543,12562,13241,13808,15239,17291,19769,19784,23000,23063,1269155,1269161,1269192,1269216,1269264,1269270,1269272,1269278,1269282,1269330,1269334,1298707,1302309,1317268]],
 ['补增益',[...Object.keys(flaskNames).map(Number),...Object.keys(elixirNames).map(Number),...Object.keys(extras).map(Number)]]
]
const useGroup=new Map(battleGroups.flatMap(([_,ids],i)=>ids.map(id=>[id,i])))
const castNames={9512:'菊花茶',10052:'法力翡翠',10057:'法力黄水晶',10058:'法力红宝石',11364:'抗魔药水',11903:'强效法力药水',17528:'强效怒气药水',17530:'超强法力药水',17531:'特效法力药水',17534:'特效治疗药水',17540:'强效石盾药水',4941:'次级石盾药水'}
// Primary talent tree -> reference flask, food aura, main-hand oil/stone,
// elixirs. A zero means the preset leaves that slot empty.
const healing=[0,1249927,2625,1250986,1250918,1250940,1250941,1250948,1250926]
const reference={
 mage:[17628,1249520,2627,17539,1250981,1250948,1250920],
 warlock:[17628,1249520,2627,1250948,1250931,17539,1250940,11474,7844],
 hunter:[1293741,1248420,1643,17538,11405,1250948],
 rogue:[1293742,1248420,2506,17538,1250931,1245249],
 warrior:[1293741,1248422,2506,17538],
 warrior2:[1293742,1248422,1703,17538,11371,1250931,11348],
 priest0:healing,priest1:healing,priest2:[17628,1249520,2627,11474,17539,1250948,1250940,1250931],
 shaman0:[17628,1249520,2627,1250972,7844,17539,1250941,1250948,1250931],
 shaman1:[17628,1248421,2506,1250948,1250972,17539,11474,17538,17038,1250920,7844],
 shaman2:[17627,1249927,2625,1250926,1250940,1250948,1250920],
 paladin0:[0,1249927,0,...healing.slice(3)],
 paladin1:[17628,1249520,2627,1310077,17539,1250931,1250948,11348,1250985,17538],
 paladin2:[17628,1249520,2506,1310077,17538,1250920,17539,1250948],
 druid0:[17628,1249520,2627,17539,1250972,1250940,1250948],
 druid1:[1293741,1248420,1703,17538,1250920,1250948,1245249,17539,7844],
 druid2:[0,1248421,0]
}

const checkLabels=[['合剂','食物','药剂','武器油 / 磨刀石','额外增益','预设匹配'],raidBuffs.map(b=>b[0]),battleGroups.map(b=>b[0])]
export function checkConsumables(u){
 const prep=u.preparation
 const uses=battleGroups.map(()=>[])
 for(const e of u.casts||[]){
  const i=useGroup.get(e.spellId)
  if(e.action==='施放'&&i!=null)uses[i].push(e)
 }
 const used=uses.map(group=>group.length>0)
 if(!prep)return {cells:[checkLabels[0].map(()=>null),raidBuffs.map(()=>null),used],uses}
 const {auras,hands,cls,tree}=prep
 const match=names=>auras.filter(id=>names[id]).map(id=>names[id])
 const flask=match(flaskNames),elixirs=match(elixirNames),extra=match(extras)
 const food=auras.filter(id=>foodAuras.includes(id)).map(id=>foodNames[id]||'食物增益 #'+id)
 const enchants=hands.map((id,i)=>(i?'副手':'主手')+' · '+(id===null?'空槽':id===0?'无临时附魔':oils[id]||'其他附魔 #'+id))
 const buffs=raidBuffs.map(([,ids])=>ids.some(id=>auras.includes(id)))
 const preset=tree!=null&&(reference[cls+tree]||reference[cls])
 const checks=[]
 if(preset){
  const [flaskId,foodId,oilId,...elixirIds]=preset
  if(flaskId)checks.push([flaskNames[flaskId],auras.includes(flaskId)])
  if(foodId)checks.push([foodNames[foodId],auras.includes(foodId)])
  if(oilId)checks.push(['主手 · '+oils[oilId],hands[0]===-1?null:hands[0]===oilId])
  for(const id of elixirIds)checks.push([elixirNames[id],auras.includes(id)])
 }
 const full=checks.length?checks.some(c=>c[1]===false)?false:checks.every(c=>c[1])?true:null:null
 const oil=hands.some(id=>!!oils[id])?true:hands.includes(-1)?null:false
 const opening=[!!flask.length,!!food.length,!!elixirs.length,oil,!!extra.length,full]
 return {cells:[opening,buffs,used],uses,checks,actual:[flask,food,elixirs,enchants,extra]}
}

export function setupConsumables(root,{esc,clock,seek,classes}){
 let tab=0,expanded=-1,rows=[],filter=-1,collapsed=false
 const titles=['开战消耗品','团队增益','战中使用']
 const notes=[
  '同类增益有一种即记为有。预设匹配按 WoWSims 的合剂、食物效果、主手油石和药剂逐项核对，仅供参考。点击团员查看明细。',
  '按开战快照检查常用团队增益。单体和群体版本均计入，祝福按实际记录显示。',
  '统计本场从开战到结束的成功施放。未见表示没有对应施放记录。点击团员查看使用时间。'
 ]
 function badge(state,yes='有',no='无'){
  return `<span class="rcState ${state==null?'rcUnknown':state?'rcYes':'rcNo'}">${state==null?'未知':state?yes:no}</span>`
 }
 function details({u,audit}){
  if(tab===2){
   const events=audit.uses.flat().sort((a,b)=>a.t-b.t)
   return events.map(e=>`<button class="rcTime" data-time="${Number(e.t)}">${clock(e.t)}　${esc(castNames[e.spellId]||e.spell)}</button>`).join('')||'本场未见已识别的消耗品施放。'
  }
  if(!audit.actual)return '没有可用的开战快照，可在团队总览补录原战斗日志。'
  if(tab===1)return raidBuffs.map(([label,ids],i)=>{
   const id=ids.find(n=>u.preparation.auras.includes(n))
   return `<span>${badge(audit.cells[1][i])} ${label}${id?' #'+id:''}</span>`
  }).join('')
  const inventory=audit.actual.map((list,i)=>list.length?`<span><b>${checkLabels[0][i]}</b>　${list.join('、')}</span>`:'').join('')
  const ref=audit.checks.map(([label,has])=>`<span>${badge(has)} ${label}</span>`).join('')
  const {cls,tree}=u.preparation
  const spec=talentClasses[cls]?.[1]?.[tree]
  const shared=['hunter','rogue','mage','warlock'].includes(cls)
  const name=!spec?'未识别专精':cls==='druid'&&tree===1?'野性 · 猫形态参考':shared?spec+' · 职业通用参考':spec
  return `${inventory}<div class="rcPreset"><b>WoWSims · ${name}</b> ${ref||'没有对应预设'}</div>`
 }
 function render(){
  const cols=checkLabels[tab]
  const values=rows.map(r=>r.audit.cells[tab])
  const missing=rows.filter(r=>!r.audit.actual).length
  const counts=cols.map((_,j)=>values.filter(v=>v[j]===true).length+'/'+values.filter(v=>v[j]!=null).length)
  const visible=rows.filter(({audit})=>filter<0||audit.cells[tab][filter]===false)
  const header=`<div class="rsBar rcHead"><h2><button data-fold aria-expanded="${!collapsed}">消耗品检查 <small>${rows.length} 人</small></button></h2>
    <div class="rsModes" role="group" aria-label="消耗品检查模式">${titles.map((label,i)=>`<button data-tab="${i}" aria-pressed="${i===tab&&!collapsed}">${label}</button>`).join('')}</div>
    ${collapsed?'':`<select aria-label="筛选消耗品缺项"><option value="-1">全部团员</option>${cols.map((c,j)=>`<option value="${j}" ${filter===j?'selected':''}>${c} · ${tab===2?'未见':j===5&&tab===0?'未匹配':'无'}</option>`).join('')}</select>`}
    <button class="rcFold" data-fold aria-expanded="${!collapsed}">${collapsed?'展开 ↓':'收起 ↑'}</button></div>`
  if(collapsed){root.innerHTML=header;return}
  const html=visible.map(({u,i,audit})=>{
   const cls=u.preparation?.cls||u.classKey
   const color=classes[cls]?.[1]||u.color
   const photo=classes[cls]?`<img src="/classes/${cls}.jpg" alt="${classes[cls][0]}">`:''
   const cells=audit.cells[tab].map((v,j)=>{
    if(tab===2)return badge(v,'已用','未见')
    if(tab===0&&j===5){
     const n=audit.checks?.filter(c=>c[1]).length
     return badge(v,'齐全',n+'/'+audit.checks?.length)
    }
    return badge(v)
   })
   return `<tr class="rcPlayer" data-row="${i}" aria-expanded="${expanded===i}"><th scope="row">
     <button class="rsName" aria-expanded="${expanded===i}" style="--class:${color}">${photo}<b>${esc(u.label)}</b><small>${expanded===i?'−':'+'}</small></button></th>
     ${cells.map(c=>'<td>'+c+'</td>').join('')}</tr>
     ${expanded===i?`<tr><td colspan="${cols.length+1}"><div class="rcDetail">${details({u,audit})}</div></td></tr>`:''}`
  }).join('')
  const note=tab!==2&&missing?`<strong>${missing} 人缺开战快照，标记为未知。可在团队总览补录日志。</strong> `:''
  root.innerHTML=header+`<div class="rcScroll"><table aria-label="${titles[tab]}"><thead><tr><th>团员 <small>人数 / 可查</small></th>${cols.map((c,i)=>`<th>${c} <small>${counts[i]}</small></th>`).join('')}</tr></thead><tbody>${html}</tbody></table>
    ${visible.length?'':'<div class="rsEmpty">没有符合筛选条件的团员</div>'}</div>
    <div class="rcNote">${note}${notes[tab]}</div>`
 }
 root.onclick=e=>{
  const target=e.target.closest('button,[data-row]')
  if(!target)return
  const d=target.dataset
  if('time' in d){seek(+d.time);return}
  if('fold' in d)collapsed=!collapsed
  else if('tab' in d){tab=+d.tab;filter=expanded=-1;collapsed=false}
  else{
   const i=+target.closest('[data-row]').dataset.row
   const box=root.querySelector('.rcScroll'),top=box.scrollTop
   expanded=expanded===i?-1:i;render()
   const scroller=root.querySelector('.rcScroll')
   scroller.scrollTop=top
   const tr=root.querySelector('[data-row="'+i+'"]')
   if(e.detail===0)tr.querySelector('button').focus({preventScroll:true})
   const bottom=(expanded===i?tr.nextElementSibling:tr).getBoundingClientRect().bottom
   scroller.scrollTop+=Math.max(0,bottom-scroller.getBoundingClientRect().bottom)
   scroller.scrollTop-=Math.max(0,root.querySelector('thead').getBoundingClientRect().bottom-tr.getBoundingClientRect().top)
   return
  }
  render()
 }
 root.onchange=e=>{filter=+e.target.value;expanded=-1;render()}
 return {
  load(players){
   rows=players.map((u,i)=>({u,i,audit:checkConsumables(u)}))
   filter=expanded=-1;render()
  },
  clear(){rows=[];root.replaceChildren()}
 }
}
