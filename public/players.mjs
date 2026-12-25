import {readFights,mergeFights,slots,reports} from './gear.mjs'
import {gold} from './model.mjs'
export function createPlayers({$,esc,icon,btn,raid,raids,all,can,model,commit,uid,api,modal,toast,entry,items,exportRows}){
 let selected='',fightID='',query='',mode='全部'
 const area=()=>$('#page'),find=()=>reports(raids()),names=()=>find().filter(p=>p.name.toLowerCase().includes(query.toLowerCase()))
 function render(){
  if(!find().some(p=>p.name===selected))selected=''
  area().innerHTML=selected?detail(find().find(p=>p.name===selected)):`<section class="panel">
  <div class="panelhead"><h2>${icon('users')}参团成员 <span class="count">${find().length}</span></h2><div class="actions">${btn('playerCsv','download','','ghost','导出成员汇总')}${can()&&!all()?btn('gearImport','upload','导入换装日志','small'):''}</div></div>
  <div class="filters"><div>${icon('search')}<input id="memberQ" value="${esc(query)}" placeholder="查找角色"></div></div>
  <p class="expl">仅统计已明确归属的个人收支。分到装备后，穿戴变化以战斗快照为准。</p>
  <div id="membersList"></div></section>`
  if(!selected){drawList();$('#memberQ').oninput=e=>{query=e.target.value;drawList()}}
  items.hydrate()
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
   <select id="fightPick" aria-label="选择战斗">${list.map(f=>'<option value="'+f.id+'" '+(f===snap?'selected':'')+'>'+esc(f.stamp+' · '+f.boss+' · '+f.result)+'</option>').join('')}</select></div>
   ${snap?`<p>${esc(snap.raid)} · ${prev?'对比上一次快照 '+esc(prev.stamp+' '+prev.boss):'首次快照，作为比较基准'}</p>
   ${prev?(snap.changes.map(c=>`<div class="diff"><small>${slots[c.i]}</small>${items.cell(c.old)} → ${items.cell(c.id)}</div>`).join('')||'<p class="green">与上次相比没有换装</p>'):''}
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
  for(const f of p.snapshots)for(const c of f.changes){
   const text=id=>id?(items.known.get(id)?.name||'#'+id):'空'
   const date=raids().find(r=>r.id===f.rid).date
   rows.push({sort:date+' '+(f.stamp.match(/\d+:\d+:\d+/)?.[0]||''),csv:[p.name,date,f.raid,f.stamp,slots[c.i],c.old+' → '+c.id,f.boss],html:`<button class="event" data-snap="${f.id}"><div>${esc(text(c.old))} → ${esc(text(c.id))}<small>${esc(f.stamp+' · '+f.boss)}</small></div><b class="amber">${slots[c.i]}</b></button>`})
  }
  return rows.sort((a,b)=>b.sort.localeCompare(a.sort))
 }
 async function importLog(){
  if(!can()||all())return toast('请选择一场可编辑的活动')
  const r=raid()
  let parsed
  modal('按战斗导入装备',`<p>选择已获许可的 WoWCombatLog 文本。按开怪时间读取每位角色的装备栏，只保存勾选的快照。请检查活动日期和角色映射。</p>
   <label class="file">${icon('upload')}选择战斗日志<input type="file" id="logGear" accept=".txt,.log"></label><p id="readStatus"></p><div id="mapping"></div>`,async()=>{
    if(!parsed)throw Error('请先选择含装备栏快照的日志')
    const map=new Map(),used=new Set()
    for(const el of document.querySelectorAll('[data-alias]')){
     const name=el.value.trim();if(!name)continue
     if(used.has(name))throw Error('角色名重复，请保留服务器名区分同名角色')
     used.add(name);map.set(parsed.players[+el.dataset.alias].guid,name)
    }
    const chosen=[...document.querySelectorAll('[data-pull]:checked')].map(el=>parsed.fights[+el.dataset.pull])
    if(!chosen.length||!map.size)throw Error('至少选择一次战斗和一名角色')
    await commit(x=>mergeFights(x.raids.find(a=>a.id===r.id),chosen,map,uid),false,()=>{mode='全部';fightID='';query='';selected='';openPage()})
   },'保存所选快照')
  const input=$('#logGear'),out=$('#mapping'),status=$('#readStatus')
  input.onchange=async()=>{
   if(!input.files[0])return
   parsed=null;out.innerHTML='';input.disabled=true;status.textContent='本地读取战斗与装备字段中…'
   try{
    const d=await readFights(input.files[0]);if(!input.isConnected)return
    status.textContent='共 '+d.all+' 次战斗，'+d.fights.length+' 次有可用快照。'+(d.invalid?d.invalid+' 条无法验证的装备记录已跳过。':'')
    if(!d.fights.length){status.textContent+='请检查是否开启高级战斗日志。缺少完整装备栏时无法推断换装。';return}
    parsed=d
    out.innerHTML=`<h3>选择战斗</h3><div class="pulls">${d.fights.map((f,i)=>`<label><input type="checkbox" data-pull="${i}" checked>${esc(f.stamp+' · '+f.boss+' · '+f.result+' · '+f.people.length+' 人')}</label>`).join('')}</div>
      <h3>关联角色</h3><p>左侧为日志原名。可手动指定，留空将忽略该角色。</p>
      ${model()?btn('matchRoster','users','用账号模型匹配名单','small'):''}
      <datalist id="rosterList">${r.members.map(n=>'<option>'+esc(n)+'</option>').join('')}</datalist>
      ${d.players.map((p,i)=>`<label class="mapRow"><span>${esc(p.name||p.alias+' · 未知角色')}</span><input list="rosterList" maxlength="80" data-alias="${i}" placeholder="角色名"></label>`).join('')}`
    const b=out.querySelector('[data-a=matchRoster]')
    if(b)b.onclick=async()=>{
     if(!confirm('只发送日志中的角色名、临时代号和本场名单给当前账号模型进行匹配，消耗账号额度。请确认已获成员许可。'))return
     b.disabled=true
     try{
      const people=d.players.map(({name,alias})=>({name,alias}))
      const {rows}=await api('recognize',{consent:true,roster:true,text:JSON.stringify({people,members:r.members})})
      let matched=0
      d.players.forEach((p,i)=>{
       const el=out.querySelector('[data-alias="'+i+'"]')
       const result=rows.find(row=>row.name===p.alias)
       if(!el.value&&p.name&&result?.person&&[p.name,...r.members].includes(result.person)){el.value=result.person;matched++}
      })
      status.textContent='已填入 '+matched+' 个角色，请检查后保存。'
     }catch(e){toast(e.message)}finally{b.disabled=false}
    }
   }catch(e){status.textContent='读取失败，请检查日志文件。'}finally{input.disabled=false}
  }
 }
 let openPage
 function setup(go){
  openPage=()=>go('players')
  document.addEventListener('change',e=>{
   if(e.target.id==='fightPick'){fightID=e.target.value;render()}
   if(e.target.id==='fightMode'){mode=e.target.value;fightID='';render()}
  })
  document.addEventListener('click',async e=>{
    const b=e.target.closest('button');if(!b)return
    const {a,person,item,snap}=b.dataset
    if(a==='gearImport')return importLog()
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
 return {render,setup}
}
