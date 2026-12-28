import {characterUI} from './talent-ui.mjs'
import {slots,reports} from './gear.mjs'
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
    <div class="gearTabs"><button id="gearStart" type="button">全团初始装备</button><button id="gearLog" type="button">逐场换装</button><button id="gearTraits" type="button">天赋与属性</button></div>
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
  const equipment=(id,lvl)=>id?`<button type="button" class="gearItem" data-item="${id}">${items.cell(id)}${lvl?`<small>${lvl}</small>`:''}</button>`:'<span class="muted">空</span>'
  const matching=row=>member.value===''||players[Number(member.value)]===row.player
  let logMode=false,traits=false
  function snapshot(f){
   const rows=(f?.rows||players.map(player=>({player,snap:player.snapshots[0]}))).filter(matching)
   if(traits)return character.overview(rows)
   if(!rows.length)return '<div class="empty">该团员本场没有装备快照</div>'
   return `<div class="gearMatrix"><div class="gearStrip gearLegend"><span>角色 / 服务器</span>${slots.map(s=>`<span>${s}</span>`).join('')}</div>
    ${rows.map(({player,snap},index)=>{
     const parts=player.name.replace(/-普通-CN$/,'').split('-')
     const marked=i=>snap.changes.some(c=>c.i===i)?'gearChanged':''
     return `<details class="gearMember" ${index===0?'open':''}>
      <summary class="gearStrip"><span class="gearWho">${icon('chevron-right')}<span><b>${esc(parts[0])}</b><small>${esc(parts.slice(1).join('-'))}</small></span></span>
       ${slots.map((label,i)=>`<span class="gearThumb ${marked(i)}">${snap.gear[i]?.[0]?items.cell(snap.gear[i][0],'icon'):'–'}</span>`).join('')}
      </summary>
      ${snap.profile?character.detail(snap):''}
      <div class="gearDetails">${snap.gear.map(([id,lvl],i)=>`<div class="${marked(i)}"><small>${slots[i]}</small>${equipment(id,lvl)}</div>`).join('')}</div>
     </details>`
    }).join('')}</div>`
  }
  function timeline(){
   return fights.map((f,i)=>{
    if(picker.value!==''&&+picker.value!==i)return ''
    const swaps=f.swaps.filter(matching)
    const present=f.rows.filter(matching)
    const baseline=present.length&&present.every(({player,snap})=>player.snapshots[0]===snap)
    const note=!present.length?'本场无快照':baseline?'初始装备基准':swaps.length?new Set(swaps.map(s=>s.player)).size+' 人 · '+swaps.length+' 处变化':'无换装'
    return `<section class="gearFight">
     <div class="gearFightHead"><b>${i+1}. ${esc(f.boss)}</b><small>${esc(fightTime(f))}</small>
      <span class="${f.result==='击杀'?'green':'muted'}">${esc(f.result)}</span>
      <span class="${swaps.length?'amber':'muted'}">${note}</span>
      <button class="small" data-gear-view="${i}">查看配装</button></div>
     ${swaps.map(c=>`<div class="gearSwap"><span>${esc(c.player.name.replace(/-普通-CN$/,''))}</span><small>${slots[c.i]}</small>
      ${equipment(c.old)}<span class="amber">→</span>${equipment(c.id)}</div>`).join('')}
    </section>`
   }).join('')
  }
  function update(){
   $('#gearStart').setAttribute('aria-pressed',String(!logMode&&!traits))
   $('#gearTraits').setAttribute('aria-pressed',String(traits))
   $('#gearLog').setAttribute('aria-pressed',String(logMode))
   const note=traits?'按团员开战时的快照展示。绿色和红色数字表示与该团员上次参战相比的变化。展开角色查看天赋节点。':logMode?'按每位团员相邻两次开战快照的物品 ID 比较，含未击杀场次。戒指和饰品按栏位分别统计。':
    (picker.value==='initial'?'每位团员首次参战时的穿戴。':'金色边框标记与上一次快照不同的栏位。')+'点击角色行展开物品名称和等级，点击装备查看属性。'
   content.innerHTML='<p class="expl">'+note+'</p>'+(logMode?timeline():snapshot(picker.value==='initial'?null:fights[+picker.value]))
   items.hydrate();character.hydrate()
  }
  function switchMode(next,index=next===true?'':'initial'){
   logMode=next===true
   traits=next==='talents'
   const url=new URL(location.href)
   if(next)url.searchParams.set('view',traits?'talents':'changes')
   else url.searchParams.delete('view')
   if(url.href!==location.href)history.replaceState(null,'',url)
   picker.replaceChildren()
   if(logMode)picker.add(new Option('全部战斗',''))
   else picker.add(new Option(traits?'每人首次参战':'全团初始装备','initial'))
   fights.forEach((f,i)=>{
    const changes=f.rows.filter(r=>r.snap.delta.talents.length).length
    picker.add(new Option(title(f,i)+(traits&&changes?' · '+changes+' 人调整天赋':''),i))
   })
   picker.value=String(index)
   update()
  }
  $('#gearStart').onclick=()=>switchMode(false)
  $('#gearLog').onclick=()=>switchMode(true)
  $('#gearTraits').onclick=()=>switchMode('talents',picker.value||'initial')
  picker.onchange=member.onchange=update
  content.onclick=e=>{
   const button=e.target.closest('[data-gear-view]')
   if(button){switchMode(false,button.dataset.gearView);picker.scrollIntoView({block:'center'})}
  }
  const view=new URLSearchParams(location.search).get('view')
  switchMode(view==='talents'?'talents':view==='changes')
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
      try{modal('装备属性',items.info(await items.get(+item)))}catch(err){toast(err.message)}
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
