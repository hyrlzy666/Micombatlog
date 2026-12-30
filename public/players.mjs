import {characterUI} from './talent-ui.mjs'
import {slots,reports} from './gear.mjs'
import {enchantSlots,enchantReport,linkHands,temporaryName} from './enchants.mjs'
import {gold} from './model.mjs'
export function createPlayers({$,esc,icon,btn,raid,raids,all,can,model,commit,uid,api,modal,toast,entry,items,exportRows}){
 const character=characterUI({esc,api,modal})
 let selected='',fightID='',query='',mode='全部'
 const area=()=>$('#page'),find=()=>reports(raids()),names=()=>find().filter(p=>p.name.toLowerCase().includes(query.toLowerCase()))
 function render(){
  if(!find().some(p=>p.name===selected))selected=''
  area().innerHTML=selected?detail(find().find(p=>p.name===selected)):`<section class="panel">
  <div class="panelhead memberHeader"><h2>${icon('users')}参团成员 <span class="count">${find().length}</span></h2><div class="actions">${!all()&&raid().fights?.length?btn('gear','shield','全团装备','small'):''}${btn('playerCsv','download','','ghost','导出成员汇总')}${can()&&!all()?btn('gearImport','upload','导入换装日志','small'):''}</div></div>
  <div class="filters"><div>${icon('search')}<input id="memberQ" value="${esc(query)}" placeholder="查找角色"></div></div>
  <p class="expl">仅统计已明确归属的个人收支。分到装备后，穿戴变化以战斗快照为准。</p>
  <div id="membersList"></div></section>`
  if(!selected){drawList();$('#memberQ').oninput=e=>{query=e.target.value;drawList()}}
  items.hydrate();character.hydrate()
 }
 function renderGear(container=area()){
  const activity=raid()
  const players=reports([activity]).filter(p=>p.snapshots.length)
  const battles=new Map()
  for(const player of players){
   for(const snap of player.snapshots){
    if(!battles.has(snap.id))battles.set(snap.id,{...snap,rows:[],swaps:[]})
    const fight=battles.get(snap.id)
    fight.rows.push({player,snap})
    for(const change of snap.changes)fight.swaps.push({...change,player})
   }
  }
  const fights=[...battles.values()].sort((a,b)=>a.when-b.when)
  const changed=players.filter(p=>p.changes).length
  const total=players.reduce((sum,p)=>sum+p.changes,0)
  const controls=btn('players','users','团员账本','ghost')+(container!==area()&&can()?btn('gearImport','upload','导入换装日志','small'):'')
  container.innerHTML=`<section class="panel gearOverview">
   <div class="panelhead"><h2>${icon('shield')}全团装备</h2><div class="actions">${controls}</div></div>
   ${!fights.length?'<div class="empty">本场活动尚无装备快照</div>':`
   <div class="gearBar">
    <div class="gearTabs"><button id="gearStart" type="button">全团初始装备</button><button id="gearEnchants" type="button">附魔检查</button><button id="gearLog" type="button">逐场换装</button><button id="gearTraits" type="button">天赋与属性</button></div>
    <small>${players.length} 人 · ${fights.length} 场战斗 · ${changed} 人换装 · ${total} 处栏位变化</small>
   </div>
   <div class="gearFilters">
    <select id="gearBattle" aria-label="选择首领战斗"></select>
    <select id="gearPlayer" aria-label="筛选团员"><option value="">全团成员</option>${players.map((p,i)=>`<option value="${i}">${esc(p.name)}</option>`).join('')}</select>
   </div>
   <div id="gearContent"></div>`}
  </section>`
  if(!fights.length)return
  const picker=$('#gearBattle'),member=$('#gearPlayer'),content=$('#gearContent')
  const fightTime=f=>f.stamp.match(/\d{1,2}:\d\d:\d\d/)?.[0]||f.stamp
  const title=(f,i)=>`${i+1}. ${fightTime(f)} · ${f.boss} · ${f.result}`
  const equipment=(id,lvl,c,temp)=>id?`<button type="button" class="gearItem" data-item="${id}" data-enchant="${esc([enchLabel(c),temp&&'临时 · '+temp].filter(Boolean).join('　'))}">${items.cell(id)}${lvl?`<small>${lvl}</small>`:''}</button>`:'<span class="muted">空</span>'
  const matching=row=>member.value===''||players[Number(member.value)]===row.player
  let logMode=false,traits=false,enchants=false,filter='all'
  const previous=new Map(),weaponCache=new Map(),rangedChecks=new Map()
  for(const player of players)player.snapshots.forEach((s,i)=>previous.set(s,player.snapshots[i-1]))
  const audit=s=>enchantReport(s,previous.get(s),items.known)
  const relevant=c=>c&&['ok','missing','unknown'].includes(c.kind)
  const enchLabel=c=>relevant(c)?'永久附魔 · '+c.text+(c.id&& !c.text.startsWith('附魔 #')?'  #'+c.id:''):''
  const badge=c=>relevant(c)?`<i class="geDot ge-${c.kind}" aria-label="${esc(enchLabel(c))}">${c.kind==='ok'?'✓':c.kind==='missing'?'!':'?'}</i>`:''
  const line=c=>relevant(c)?`<span class="geEffect ge-${c.kind}">${esc(c.text)}${c.before?'<small>原为 '+esc(c.before.text)+'</small>':''}</span>`:''
  const handKey=s=>s.stamp.split('.')[0]+'|'+s.boss
  const hands=({snap,player})=>snap.profile?.hands||weaponCache.get(handKey(snap))?.data?.get(player.name)
  const temporary=(row,i)=>{
   if(i!==15&&i!==16||!row.snap.gear[i]?.[0])return ''
   const data=hands(row)
   return !data&&weaponCache.get(handKey(row.snap))?.loading?'读取中…':temporaryName(data?.[i-15])
  }
  const chooseRows=f=>(f?.rows||players.map(player=>({player,snap:player.snapshots[0]}))).filter(matching)
  let version=0,shown=[],pending=false
  function prepare(rows,token){
   const jobs=new Set()
   for(const {snap} of rows){
    for(const check of [snap,previous.get(snap)]){
     const ranged=check?.gear[17]?.[0]
     if(!ranged||items.known.has(ranged)||check.profile?.enchants?.[17])continue
     if(!rangedChecks.has(ranged))rangedChecks.set(ranged,items.get(ranged).finally(()=>rangedChecks.set(ranged,null)))
     if(rangedChecks.get(ranged))jobs.add(rangedChecks.get(ranged))
    }
    if(!enchants||snap.profile?.hands)continue
    const key=handKey(snap)
    if(!weaponCache.has(key)){
     const matches=(activity.pulls||[]).filter(p=>p.stamp+'|'+p.boss===key&&p.key)
     const entry={loading:matches.length===1}
     weaponCache.set(key,entry)
     if(entry.loading){
      const p=matches[0]
      entry.pending=api('replay/'+p.key).then(d=>{entry.data=linkHands(p,d)}).finally(()=>{entry.loading=false})
     }
    }
    const entry=weaponCache.get(key)
    if(entry.loading)jobs.add(entry.pending)
   }
   pending=jobs.size>0
   if(pending)Promise.allSettled(jobs).then(()=>{
    if(token===version&&content.isConnected)update(true)
   })
  }
  function enchantPage(rows){
   const group=rows.map(row=>({...row,...audit(row.snap)}))
   const n=key=>group.filter(r=>r[key].length).length
   const ok=group.reduce((n,r)=>n+r.ok,0),miss=group.reduce((n,r)=>n+r.missing.length,0)
   const filters=[['all','全部团员',group.length],['missing','缺少附魔',n('missing')],['complete','附魔齐全',group.filter(r=>r.complete).length],['unknown','待确认',n('unknown')],['changed','附魔变化',n('changed')]]
   shown=group.filter(r=>filter==='all'||(filter==='complete'?r.complete:r[filter].length))
   return `<div class="geTools">
    <div class="geCounts">${filters.map(([key,title,count])=>`<button data-ge-filter="${key}" aria-pressed="${filter===key}">${title} <b>${count}</b></button>`).join('')}</div>
    <span>已附魔 <b>${ok} / ${ok+miss}</b> · 缺 <em>${miss}</em> 处</span>
    <button class="small" data-ge-export ${shown.length&&!pending?'':'disabled'}>${icon('download')}${pending?'读取中…':'导出明细'}</button>
   </div><div class="geRows">${shown.map((row,index)=>{
    const {player,snap,slots:cells,missing,unknown,changed,complete,ok,total}=row
    const brief=[missing.length&&'缺少 · '+missing.map(c=>slots[c.i]).join('、'),unknown.length&&'待确认 · '+unknown.map(c=>slots[c.i]).join('、'),complete&&'永久附魔齐全'].filter(Boolean).join('　')
    const ids=[...new Set([...enchantSlots,...cells.filter(c=>c.kind==='ok').map(c=>c.i)])]
    return `<details class="geMember" data-name="${esc(player.name)}" ${index===0?'open':''}>
     <summary>${icon('chevron-right')}<b>${esc(player.name.replace(/-普通-CN$/,''))}</b>
     <span class="geMeter"><i><i style="width:${total?100*ok/total:0}%"></i></i>${total?ok+' / '+total:'—'}</span>
     <span class="geBrief ge-${missing.length?'missing':complete?'ok':'unknown'}">${brief||'无可检查装备'}</span>
     ${changed.length?'<span class="amber">'+changed.length+' 处变化</span>':''}</summary>
     <div class="geGrid">${ids.map(i=>{
      const c=cells[i],temp=temporary(row,i)
      if(!c)return ''
      return `<div class="geSlot geState-${c.kind}"><div><small>${slots[i]}</small>${c.id>0?'<small>#'+c.id+'</small>':''}</div>
       ${equipment(c.item,snap.gear[i][1],c,temp)}
       ${line(c)||'<small>'+esc(c.text)+'</small>'}
       ${temp?'<small class="geTemp">临时 · '+esc(temp)+'</small>':''}</div>`
     }).join('')}</div></details>`
   }).join('')||'<div class="empty">没有符合条件的团员</div>'}</div>`
  }
  function exportEnchants(){
   exportRows([['角色','战斗时间','首领','栏位','物品 ID','装备','附魔 ID','永久附魔','变更前附魔','临时附魔'],...shown.flatMap(r=>r.slots
    .filter(c=>enchantSlots.includes(c.i)||c.kind==='ok').map(c=>[r.player.name,r.snap.stamp,r.snap.boss,slots[c.i],c.item||'',items.known.get(c.item)?.name||'',c.id||'',c.text,c.before?.text||'',temporary(r,c.i)]))])
  }
  function snapshot(f){
   const rows=chooseRows(f)
   if(traits)return character.overview(rows)
   if(!rows.length)return '<div class="empty">该团员本场没有装备快照</div>'
   prepare(rows,version)
   if(enchants)return enchantPage(rows)
   return `<div class="gearMatrix"><div class="gearStrip gearLegend"><span>角色 / 服务器</span>${slots.map(s=>`<span>${s}</span>`).join('')}</div>
    ${rows.map(({player,snap},index)=>{
     const parts=player.name.replace(/-普通-CN$/,'').split('-')
     const checks=audit(snap)
     const marked=i=>snap.changes.some(c=>c.i===i)?'gearChanged':''
     return `<details class="gearMember" data-name="${esc(player.name)}" ${index===0?'open':''}>
      <summary class="gearStrip"><span class="gearWho">${icon('chevron-right')}<span><b>${esc(parts[0])}</b><small>${esc(parts.slice(1).join('-'))}</small></span></span>
       ${slots.map((label,i)=>`<span class="gearThumb ${marked(i)}" data-enchant="${esc(enchLabel(checks.slots[i]))}">${snap.gear[i]?.[0]?items.cell(snap.gear[i][0],'icon'):'–'}${badge(checks.slots[i])}</span>`).join('')}
      </summary>
      ${snap.profile?character.detail(snap):''}
      <div class="gearDetails">${snap.gear.map(([id,lvl],i)=>`<div class="${marked(i)}"><small>${slots[i]}</small>${equipment(id,lvl,checks.slots[i])}${line(checks.slots[i])}</div>`).join('')}</div>
     </details>`
    }).join('')}</div>`
  }
  function timeline(){
   prepare(fights.flatMap((f,i)=>picker.value===''||i===+picker.value?f.rows.filter(matching):[]),version)
   return fights.map((f,i)=>{
    if(picker.value!==''&&+picker.value!==i)return ''
    const swaps=f.swaps.filter(matching)
    const present=f.rows.filter(matching)
    const changes=present.flatMap(({player,snap})=>audit(snap).changed.map(c=>({...c,player})))
    const sameItem=changes.filter(c=>c.item===c.before.item)
    const baseline=present.length&&present.every(({player,snap})=>player.snapshots[0]===snap)
    const note=!present.length?'本场无快照':baseline?'初始装备基准':swaps.length?new Set(swaps.map(s=>s.player)).size+' 人 · '+swaps.length+' 处变化':'无换装'
    return `<section class="gearFight">
     <div class="gearFightHead"><b>${i+1}. ${esc(f.boss)}</b><small>${esc(fightTime(f))}</small>
      <span class="${f.result==='击杀'?'green':'muted'}">${esc(f.result)}</span>
      <span class="${swaps.length?'amber':'muted'}">${note}</span>
      ${changes.length?`<button class="small" data-ge-view="${i}">${changes.length} 处附魔变化</button>`:''}
      <button class="small" data-gear-view="${i}">查看配装</button></div>
     ${[...swaps,...sameItem].map(c=>{
      const effect=changes.find(e=>e.player===c.player&&e.i===c.i)
      const side=(item,meta)=>`<div>${equipment(item,null,meta)}${meta?`<span class="geEffect ge-${meta.kind}">${esc(meta.text)}</span>`:''}</div>`
      return `<div class="gearSwap"><span>${esc(c.player.name.replace(/-普通-CN$/,''))}</span><small>${slots[c.i]}${c.before?' · 仅附魔':''}</small>
       ${side(c.old??c.item,effect?.before)}<span class="amber">→</span>${side(c.item??c.id,effect)}</div>`
     }).join('')}
    </section>`
   }).join('')
  }
  function update(preserve=false){
   version++
   const open=preserve===true?new Set([...content.querySelectorAll('details[data-name][open]')].map(el=>el.dataset.name)):null
   $('#gearStart').setAttribute('aria-pressed',String(!logMode&&!traits&&!enchants))
   $('#gearEnchants').setAttribute('aria-pressed',String(enchants))
   $('#gearTraits').setAttribute('aria-pressed',String(traits))
   $('#gearLog').setAttribute('aria-pressed',String(logMode))
   const note=enchants?'按开战快照检查永久附魔，含护甲片和瞄准镜。空槽、无需附魔和待确认部位不计入覆盖率。武器油、磨刀石等单独显示。变化与上次参战比较。':
    traits?'按团员开战时的快照展示。绿色和红色数字表示与该团员上次参战相比的变化。展开角色查看天赋节点。':logMode?'比较每位团员相邻两次开战快照，含未击杀场次。仅改变永久附魔时单独标记，不计入换装次数。':
    (picker.value==='initial'?'每位团员首次参战时的穿戴。':'金色边框标记与上一次快照不同的栏位。')+'<span class="ge-ok">✓ 已附魔</span>　<span class="ge-missing">! 缺少附魔</span>　<span class="ge-unknown">? 待确认</span>　展开角色查看附魔效果。'
   content.innerHTML='<p class="expl">'+note+'</p>'+(logMode?timeline():snapshot(picker.value==='initial'?null:fights[+picker.value]))
   if(open)for(const d of content.querySelectorAll('details[data-name]'))d.open=open.has(d.dataset.name)
   items.hydrate();character.hydrate()
  }
  function switchMode(next,index=next===true?'':'initial'){
   logMode=next===true
   traits=next==='talents'
   enchants=next==='enchants'
   filter='all'
   const url=new URL(location.href)
   if(next)url.searchParams.set('view',traits?'talents':enchants?'enchants':'changes')
   else url.searchParams.delete('view')
   if(url.href!==location.href)history.replaceState(null,'',url)
   picker.replaceChildren()
   if(logMode)picker.add(new Option('全部战斗',''))
   else picker.add(new Option(traits||enchants?'每人首次参战':'全团初始装备','initial'))
   fights.forEach((f,i)=>{
    const changes=f.rows.filter(r=>r.snap.delta.talents.length).length
    const count=enchants?f.rows.filter(r=>audit(r.snap).changed.length).length:0
    picker.add(new Option(title(f,i)+(traits&&changes?' · '+changes+' 人调整天赋':count?' · '+count+' 人附魔变化':''),i))
   })
   picker.value=String(index)
   update()
  }
  $('#gearStart').onclick=()=>switchMode(false)
  $('#gearEnchants').onclick=()=>switchMode('enchants',picker.value||'initial')
  $('#gearLog').onclick=()=>switchMode(true)
  $('#gearTraits').onclick=()=>switchMode('talents',picker.value||'initial')
  picker.onchange=member.onchange=update
  content.onclick=e=>{
   const chip=e.target.closest('[data-ge-filter]')
   if(chip){filter=chip.dataset.geFilter;update();return}
   if(e.target.closest('[data-ge-export]')){exportEnchants();return}
   const changes=e.target.closest('[data-ge-view]')
   if(changes){switchMode('enchants',changes.dataset.geView);filter='changed';update();picker.scrollIntoView({block:'center'});return}
   const button=e.target.closest('[data-gear-view]')
   if(button){switchMode(false,button.dataset.gearView);picker.scrollIntoView({block:'center'})}
  }
  const view=new URLSearchParams(location.search).get('view')
  switchMode(view==='talents'||view==='enchants'?view:view==='changes')
 }
 function drawList(){
  $('#membersList').innerHTML='<div class="memberRow labels"><span>角色 / 参团</span><span>个人收入</span><span>个人支出</span><span>净额</span><span>获得装备</span><span>换装部位次数</span><span></span></div>'+ (names().map(p=>`<button class="memberRow" data-person="${esc(p.name)}"><div><b>${esc(p.name)}</b><small>${p.raids.size} 场活动 · ${p.snapshots.length} 次快照</small></div>
  <span class="green">${gold(p.in)} G</span><span class="red">${gold(p.out)} G</span><span class="amber">${gold(p.in-p.out)} G</span><span>${p.loot} 件</span><span>${p.snapshots.length<2?'—':p.changes+' 次'}</span>${icon('chevron-right')}</button>`).join('')||'<div class="empty">暂无成员，请录入参团名单或导入日志。</div>')
 }
 function detail(p){
  const list=p.snapshots.filter(f=>mode==='全部'||f.result===mode),snap=list.find(f=>f.id===fightID)||list.at(-1)
  const prev=snap?p.snapshots[p.snapshots.indexOf(snap)-1]:null
  const totals=[['收入',gold(p.in)+' G','green'],['支出',gold(p.out)+' G','red'],['净额',gold(p.in-p.out)+' G','amber'],['已获得',p.loot+' 件','purple']]
  const controls=can()&&!all()?btn('personMoney','coins','记收支','small')+btn('personLoot','plus','记掉落','small'):''
  return `<section class="panel profile">
   <div class="panelhead"><h2>${btn('membersBack','arrow-left','','ghost','返回成员列表')}${esc(p.name)}</h2><div class="actions">${controls}</div></div>
   <div class="pTotals">${totals.map(([label,value,c])=>'<div><small>'+label+'</small><strong class="'+c+'">'+value+'</strong></div>').join('')}</div></section>
   <div class="grid profile"><section class="panel">
   <div class="panelhead"><h2>${icon('shield')}战斗装备</h2>${can()&&!all()?btn('gearImport','upload','导入日志','small'):''}</div>
   ${p.snapshots.length?`<div class="body"><div class="battleFilter"><select id="fightMode" aria-label="战斗结果">${['全部','击杀','未击杀','未知'].map(s=>'<option '+(s===mode?'selected':'')+'>'+s+'</option>').join('')}</select>
   <select id="fightPick" aria-label="选择战斗">${list.map(f=>'<option value="'+f.id+'" '+(f===snap?'selected':'')+'>'+esc(f.stamp+' · '+f.boss+' · '+f.result+(f.delta.talents.length?' · 天赋调整':''))+'</option>').join('')}</select></div>
   ${snap?`<p>${esc(snap.raid)} · ${prev?'对比上一次快照 '+esc(prev.stamp+' '+prev.boss):'首次快照，作为比较基准'}</p>
   ${prev?(snap.changes.map(c=>`<div class="diff"><small>${slots[c.i]}</small>${items.cell(c.old)} → ${items.cell(c.id)}</div>`).join('')||'<p class="green">与上次相比没有换装</p>'):''}
   ${character.detail(snap)}
   <div class="slotGrid">${snap.gear.map(([id,lvl],i)=>`<button type="button" class="slot ${snap.changes.some(c=>c.i===i)?'changed':''}" ${id?'data-item="'+id+'"':'disabled'}><small>${slots[i]}${lvl?' · '+lvl:''}</small>${items.cell(id)}</button>`).join('')}</div>
   ${can()?btn('removeFight','trash-2','删除本次战斗的全团快照','ghost'):''}`:'没有符合条件的战斗'}</div>`:'<div class="empty">尚无穿戴快照<small>请导入包含 COMBATANT_INFO 的战斗日志</small></div>'}
   </section>
   <section class="panel"><div class="panelhead"><h2>${icon('history')}个人明细</h2>${btn('detailCsv','download','','ghost','导出个人明细')}</div>
   ${events(p).map(x=>x.html).join('')||'<div class="empty">暂无记录</div>'}
   </section></div>`
 }
 function events(p){
  const rows=p.history.map(e=>{
    const v=e.kind==='loot'?'获得 ×'+e.qty:(e.kind==='in'?'+':'−')+gold(e.amount)+' G'
    return {sort:e.date+' '+e.time,csv:[p.name,e.date,e.raid,e.time,e.name,v,e.note],html:`<button class="event" data-a="row/${e.rid}/${e.id}"><div>${e.kind==='loot'?items.cell(items.idFor(e),'icon'):''} ${esc(e.name)}<small>${esc(e.date+' · '+e.raid+' · '+e.time)}</small></div><b class="${e.kind==='loot'?'purple':e.kind==='in'?'green':'red'}">${v}</b></button>`}
  })
  for(const f of p.snapshots){
   const {talents,stats}=f.delta
   if(!talents.length&&!stats.length)continue
   const label=[talents.length?'天赋 '+talents.length+' 项':'',stats.length?'属性 '+stats.length+' 项':''].filter(Boolean).join(' · ')
   rows.push({sort:f.date+' '+f.stamp,csv:[p.name,f.date,f.raid,f.stamp,'角色变化',label,f.boss],html:`<button class="event" data-snap="${f.id}"><div>${esc(f.boss)}<small>${esc(f.stamp)}</small></div><b class="amber">${label}</b></button>`})
  }
  for(const f of p.snapshots)for(const c of f.changes){
   const text=id=>id?(items.known.get(id)?.name||'#'+id):'空'
   const date=raids().find(r=>r.id===f.rid).date
   rows.push({sort:date+' '+(f.stamp.match(/\d+:\d+:\d+/)?.[0]||''),csv:[p.name,date,f.raid,f.stamp,slots[c.i],c.old+' → '+c.id,f.boss],html:`<button class="event" data-snap="${f.id}"><div>${esc(text(c.old))} → ${esc(text(c.id))}<small>${esc(f.stamp+' · '+f.boss)}</small></div><b class="amber">${slots[c.i]}</b></button>`})
  }
  return rows.sort((a,b)=>b.sort.localeCompare(a.sort))
 }
 function setup(){
  document.addEventListener('change',e=>{
   if(e.target.id==='fightPick'){fightID=e.target.value;render()}
   if(e.target.id==='fightMode'){mode=e.target.value;fightID='';render()}
  })
  document.addEventListener('click',async e=>{
    const b=e.target.closest('button');if(!b)return
    const {a,person,item,snap}=b.dataset
    if(!['membersBack','personMoney','personLoot','playerCsv','detailCsv','removeFight'].includes(a)&&!person&&!item&&!snap)return
    const p=find().find(x=>x.name===selected)
    if(a==='playerCsv')return exportRows([['角色','活动数','收入 G','支出 G','净额 G','获得装备','穿戴快照','换装部位次数'],...names().map(x=>[x.name,x.raids.size,gold(x.in,false),gold(x.out,false),gold(x.in-x.out,false),x.loot,x.snapshots.length,x.snapshots.length>1?x.changes:''])])
    if(a==='detailCsv')return exportRows([['角色','日期','活动','时间','项目','变化','说明'],...events(p).map(x=>x.csv)])
    if(a==='personMoney'||a==='personLoot')return entry(a==='personMoney'?'in':'loot',{person:selected,scope:'personal'})
    if(item){
      try{modal('装备属性',items.info(await items.get(+item),b.dataset.enchant))}catch(err){toast(err.message)}
      return
    }
    if(a==='removeFight'){
      const id=$('#fightPick').value
      if(confirm('确定删除本次开怪的全团穿戴快照？掉落和账目不受影响。'))await commit(x=>{for(const r of x.raids)if(r.fights)r.fights=r.fights.filter(f=>f.id!==id)})
      return
    }
    if(!snap)selected=person||''
    fightID=snap||'';mode='全部';render();area().scrollIntoView({block:'start'})
  })
 }
 return {render,renderGear,setup}
}
