import {specs,forecast,wclRef,wclData,parseScore,number,signed,seconds,durationLabel} from './forecast.mjs'
import {slots} from './gear.mjs'

export function resultCard(p,esc,remove=false){
 const x=forecast(p),leaders=x.leaders.map(r=>esc(r.person)).join('、')
 const close=x.ranked .filter(r=>Math.abs(r.ratio)<(r.uncertainty||0))
 return `<div class="predResult">
 <b>${esc(p.boss)} · ${p.source==='WCL'?'Warcraft Logs':'手动录入'} · ${x.ranked.length} 人对比</b>
 <div class="predNums"><div>团队 DPS<strong>${number(p.team)} → ${number(x.next)}</strong>${signed(x.delta)} DPS</div>
 <div>击杀时长<strong>${number(p.duration)} → ${seconds(x.time)}</strong>${durationLabel(x.saved)}</div></div>
 <b class="predLead">${leaders?'预计提升最大　'+leaders+'　'+signed(x.leaders[0].delta)+' DPS':'暂无正向提升'}</b>
 ${x.ranked.map((r,i)=>`<div class="predLine"><div><b>${i+1}　${esc(r.person)}</b>　${esc(r.upgrade)}
 <small>${esc(r.method)} · 跑分 ${number(r.before)} → ${number(r.after)}</small>
 <small>实战 ${number(r.actual)} → 预计 ${number(r.next)} DPS</small></div>
 <div><strong>${signed(r.delta)} DPS</strong><small>${signed(r.ratio*100)}%</small>${remove?`<button type="button" data-drop="${p.rows.findIndex(t=>t.person===r.person)}">移除</button>`:''}</div></div>`).join('')}
 <p>按实战 DPS × 新旧跑分比估算，按预计增加的 DPS 排名。 对比覆盖全团 ${number(x.covered/p.team*100)}% 输出，其余成员不变。固定耗时 ${seconds(p.fixed||0)}。假设同一首领、阵容与机制，实际表现可能不同。</p>
 ${close.length?`<p>接近模拟波动范围，提升方向待验证：${close.map(r=>esc(r.person)).join('、')}</p>`:''}
 </div>`
}
export function predictionPanel(raid,{esc,can,btn,icon}){
 const saved=raid.projections||[]
 if(!can()&&!saved.length)return ''
 return `<section class="panel forecastPanel"><div class="panelhead"><h2>${icon('swords')}下次战斗预测</h2>
 ${can()?btn('predict','plus','配装跑分','small'):''}</div>
 ${saved.length?saved.map(p=>`<details><summary>${esc(p.boss)} · ${signed(forecast(p).delta)} DPS · ${durationLabel(forecast(p).saved)}</summary>${resultCard(p,esc)}${can()?btn('removePrediction/'+saved.indexOf(p),'trash-2','删除预测','ghost'):''}</details>`).join(''):'<p class="expl">用 Warcraft Logs 的实战数据和新旧配装跑分，估算个人提升和击杀时长。</p>'}</section>`
}
export function predictionDialog({$,esc,raid,modal,api,toast,commit,host,items}){
 const target=raid(),drops=target.rows.filter(e=>e.kind==='loot'&&e.status==='已分配')
 const battles=target.fights||[]
 const old=target.projections||[]
 const option=(v,label)=>`<option value="${esc(v)}">${esc(label)}</option>`
 const field=(id,label,placeholder='',type='text')=>`<label>${label}<input type="${type}" id="${id}" placeholder="${placeholder}" autocomplete="off"></label>`
 const select=(id,label,list)=>`<label>${label}<select id="${id}">${list}</select></label>`
 let players=[],source='录入',rows=[],pending=false,locked=false
 modal('下次战斗预测',`<div id="predict">
 ${old.length?select('existing','预测方案',option('','新建方案')+old.map((o,i)=>option(i,'继续对比 · '+o.boss)).join('')):''}
 <details id="predWcl"><summary>从 Warcraft Logs 导入公开击杀</summary>
 ${host?`<p>客户端凭据仅在本机用于向 WCL 申请临时访问令牌，留空会读取主机环境变量。<a href="https://www.warcraftlogs.com/api/clients/" target="_blank" rel="noreferrer">管理 API 客户端 ↗</a></p>
 <div class="predGrid">${field('client','Client ID')+field('secret','Client Secret','','password')}</div>
 ${field('link','报告链接或报告码','https://cn.forever.warcraftlogs.com/reports/…')}
 <div id="killSelect"></div><button class="glass" type="button" id="fetchKill">读取 WCL 报告</button>`:'<p>请在开服电脑读取公开报告，或粘贴单次击杀数据。</p>'}
 <p>也可以粘贴一次击杀的 API JSON（fights、table 和可选的 events），或逐行粘贴「角色名 实战DPS」。文本方式需另填首领和击杀秒数。</p>
 <textarea id="pasteDps" rows="3" placeholder="凛冬 1100.5&#10;晚风听雨 980"></textarea>
 <button class="glass" type="button" id="parseFight">导入粘贴内容</button></details>
 <h3>1　选择基准击杀</h3>
 <div class="predGrid">${field('bossName','首领名称','同一首领与难度')+field('duration','击杀时长（秒）','如 180')+field('teamDps','全团实战 DPS','含未换装成员')+field('fixed','固定耗时（秒）','如转阶段，默认 0')}</div>
 <p id="predSource">可直接填写击杀数据。只使用完整击杀，请填写整场平均 DPS。</p>
 <h3>2　逐人比较配装</h3>
 <div class="predGrid"><label>团员<input id="player" list="pNames" autocomplete="off" maxlength="80"><datalist id="pNames"></datalist></label>${field('actual','个人实战 DPS','整场平均')}</div>
 <div id="earned"></div>
 ${select('strategy','跑分方式',option('local','本地 WoWSims Forever · 自动对比')+option('site','WoWSimsCN · 使用网页实测结果'))}
 <div id="automatic">
 <div class="predGrid">${select('spec','职业专精',option('','请选择')+Object.entries(specs).map(([k,v])=>option(k,v)).join(''))+select('baseline','旧配装','')}</div>
 ${field('upgradeIds','换装物品 ID · 多件用逗号隔开','如 17078,18813@10')}
 ${select('swapSlot','单件装备目标栏位',option('','按装备类型匹配')+[10,11,12,13,15,16].map(i=>option(i,slots[i])).join(''))}
 <p>多件换装时，戒指、饰品和武器在 ID 后指定栏位。戒指 @10 / @11，饰品 @12 / @13，主手 @15，副手 @16。请确认符合职业限制。新装按无附魔计算。</p>
 <details><summary>天赋与模拟假设</summary>${field('talents','天赋数字串（可选）','留空使用专精预设')}
 <p>单目标 63 级，按实战时长和相同种子各模拟 800 次。使用专精预设的循环、种族和增益。日志快照只含装备 ID，WCL 有附魔时沿用旧装附魔。请核对天赋与实际打法。</p></details>
 </div>
 <div id="webSim" hidden><p><a href="https://wowsimscn.com/" target="_blank" rel="noreferrer">打开 WoWSimsCN 跑分 ↗</a>　在相同天赋、循环、增益和时长下分别模拟换装前后。粘贴两次结果中的 DPS 行或数字。</p>
 ${field('itemNote','本次装备变化','如 主手换为死亡召唤者')}
 <div class="predGrid">${field('prior','旧装模拟 DPS','DPS 1000 ± 35')+field('later','新装模拟 DPS','DPS 1080 ± 38')}</div></div>
 <button class="glass" type="button" id="simulate">跑分并加入对比</button>
 <div id="predFeedback" role="status"></div>
 <h3>3　核对预测</h3><div id="predPreview"></div>
 <p>保存后会写入当前活动和离线战报。同名首领只保留本次方案，可在名称中区分难度。</p></div>`,()=>{
  if(pending)throw Error('请等本次跑分完成')
  if(!rows.length)throw Error('请先添加换装对比')
  const record=current()
  forecast(record)
  if(old.some(p=>p.boss===record.boss)&&!confirm('覆盖该首领原有的预测方案？'))return
  return commit(book=>{
   const r=book.raids.find(r=>r.id===target.id)
   r.projections=[record,...(r.projections||[]).filter(p=>p.boss!==record.boss)]
  })
 },'保存到战报')
 const el=id=>$('#predict #'+id),val=id=>el(id).value.trim(),num=id=>Number(val(id).replace(/[,，]/g,''))
 const current=()=>({boss:val('bossName'),duration:num('duration'),fixed:num('fixed'),team:num('teamDps'),source,rows})
 const msg=s=>{el('predFeedback').textContent=s}
 const lock=state=>{
  pending=state
  for(const f of $('#predict').querySelectorAll('input,button,select,textarea'))f.disabled=state
  $('dialog [type=submit]').disabled=state
 }
 const action=(id,fn)=>{if(el(id))el(id).onclick=async()=>{
  if(pending)return
  const root=$('#predict') 
  try{$('#error').hidden=true;lock(true);await fn(root)}
  catch(e){if(root.isConnected){msg('');toast(e.message)}}
  finally{if(root.isConnected)lock(false)}
 }}
 function names(){
  el('pNames').innerHTML=[...new Set([...players.map(p=>p.person),...drops.map(d=>d.person),...target.members,...rows.map(r=>r.person)])].map(p=>option(p,p)).join('')
 }
 function member(){
  const person=val('player'),p=players.find(p=>p.person===person)
  const saved=rows.find(r=>r.person===person)
  el('actual').value=p?.actual??saved?.actual??''
  const owned=drops.filter(d=>d.person===person)
  el('earned').innerHTML=owned.length?'<p>本场获得　'+owned.map(d=>esc(d.name)+(items.idFor(d)?' #'+items.idFor(d):'')).join('、')+'</p>':''
  el('upgradeIds').value=owned.map(e=>items.idFor(e)).filter(Boolean).join(',')
  el('itemNote').value=owned.map(e=>e.name).join('、')
  el('swapSlot').value=el('prior').value=el('later').value=el('talents').value=el('spec').value=''
  el('baseline').innerHTML=(p?.gear?.some(g=>g[0])?option('wcl','本次 WCL 击杀配装'):'')+
   battles.map((f,i)=>f.people.some(q=>q.person===person)?option(i,f.boss+' '+f.stamp):'').join('')+
   option('preset','专精预设 · 非本人装备')
 }
 function preview(){
  el('predPreview').innerHTML=rows.length?resultCard(current(),esc,true):'<p>还没有对比结果。</p>'
 }
 function load(d,src){
  if(rows.length&&!confirm('切换基准会清空本窗口的对比，是否继续？'))return
  rows=d.rows?[...d.rows]:[];locked=d.duration||false;players=d.players||[];source=src
  el('teamDps').value=d.team??'';el('bossName').value=d.boss||'';el('duration').value=d.duration||'';el('fixed').value=d.fixed||0
  names()
  el('player').value=players.find(p=>drops.some(e=>e.person===p.person))?.person||players[0]?.person||rows[0]?.person||drops[0]?.person||''
  member();preview()
  el('predWcl').open=false
  el('predSource').textContent=(src==='WCL'?'WCL 击杀':'手动基准')+' · '+players.length+' 位成员有输出明细。请核对团队总 DPS 和同名角色。'
 }
 action('fetchKill',async root=>{
  const ref=wclRef(val('link'))
  if(el('chooseKill'))ref.fight=num('chooseKill')
  const button=el('fetchKill')
  button.textContent='读取中…'
  let data
  try{data=await api('wcl',{...ref,client:val('client'),secret:val('secret')})}
  finally{button.textContent='读取 WCL 报告'}
  if(!root.isConnected)return
  if(data.fights){
   if(!data.fights.length)throw Error('报告中没有完整击杀')
   el('killSelect').innerHTML=select('chooseKill','选择击杀',data.fights.map(f=>option(f.id,'#'+f.id+' '+f.name+' · '+seconds((f.endTime-f.startTime)/1000))).join(''))
   button.textContent='导入选中击杀'
  }else{el('secret').value='';load(data,'WCL')}
 })
 if(el('link'))el('link').oninput=()=>{el('killSelect').innerHTML='';el('fetchKill').textContent='读取 WCL 报告'}
 action('parseFight',()=>{
  const s=val('pasteDps')
  if(s.startsWith('{'))return load(wclData(JSON.parse(s)),'WCL')
  const list=s.split(/\r?\n/).filter(Boolean).map(line=>{
   const m=line.trim().match(/^(.+?)\s+([\d,.]+)$/)
   if(!m||!(Number(m[2].replaceAll(',',''))>0))throw Error('每行请按「角色名 实战DPS」填写')
   return {person:m[1].trim(),actual:Number(m[2].replaceAll(',',''))}
  })
  if(!list.length||new Set(list.map(p=>p.person)).size!==list.length)throw Error('名单为空或有重复')
  load({boss:val('bossName'),duration:num('duration'),players:list,team:num('teamDps')||list.reduce((n,p)=>n+p.actual,0)},'录入')
 })
 el('strategy').onchange=()=>{
  const web=val('strategy')==='site'
  el('webSim').hidden=!web;el('automatic').hidden=web
  el('simulate').textContent=web?'加入网页跑分结果':'跑分并加入对比'
 }
 if(el('existing'))el('existing').onchange=()=>{const p=old[val('existing')];load(p||{},p?.source||'录入')}
 el('player').oninput=member
 for(const key of ['duration','teamDps','bossName','fixed']){
  el(key).onchange=()=>{
   if(rows.length&&key==='duration'&&locked&&num(key)!==locked){
    el(key).value=locked;return toast('请先移除已计算的结果，再更改战斗时长')
   }
   if(key!=='fixed')source='录入'
   try{preview()}catch(e){el('predPreview').textContent=e.message}
  }
 }
 el('predPreview').onclick=e=>{
  if(e.target.dataset.drop!==undefined&&!pending){rows.splice(+e.target.dataset.drop,1);preview()}
 }
 action('simulate',async root=>{
  const person=val('player'),actual=num('actual'),b=current()
  if(!person||!(actual>0)||!b.boss||!b.team||!b.duration)throw Error('先填写基准击杀、团员和实战 DPS')
  const p=players.find(p=>p.person===person)
  const changedSource=source==='WCL'&&(!p||actual!==p.actual)
  let result
  if(val('strategy')==='site'){
   result={method:'WoWSimsCN · 网页录入',upgrade:val('itemNote'),before:parseScore(val('prior')),after:parseScore(val('later'))}
  }else{
   const k=val('baseline')
   const gear=k==='wcl'?p?.gear:battles[k]?.people.find(q=>q.person===person)?.gear
   const replacements=val('upgradeIds').split(/[\s,，]+/).filter(Boolean).map(v=>{
    const m=v.match(/^#?(\d+)(?:@(10|11|12|13|15|16))?$/)
    if(!m)throw Error('请核对物品 ID 和目标栏位')
    return {id:+m[1],slot:m[2]?+m[2]:undefined}
   })
   if(replacements.length===1&&val('swapSlot')&&!replacements[0].slot)replacements[0].slot=num('swapSlot')
   if(k==='preset'&&!confirm('本次用专精预设替代本人旧装备，结果只供参考。继续跑分？'))return
   msg('正在本机比较两套装备…')
   result=await api('simulate',{spec:val('spec'),items:replacements,gear,talents:val('talents'),usePreset:k==='preset',origin:k==='wcl'?'WCL':'日志',duration:b.duration})
   if(!root.isConnected)return
   const named=result.upgrade.replace(/→#(\d+)/g,(s,id)=>{
    const label=drops.find(d=>d.person===person&&items.idFor(d)===+id)?.name||items.known.get(+id)?.name
    return label?'→'+label+' #'+id:s
   })
   if(named.length<=80)result.upgrade=named
  }
  const next=[...rows.filter(r=>r.person!==person),{...result,person,actual}]
  forecast({...b,rows:next})
  if(changedSource)source='录入'
  rows=next;locked=b.duration;preview();names();msg(person+' 已加入。切换团员可继续比较，同名结果将更新。')
  el('predPreview').scrollIntoView({block:'nearest'})
 })
 names();el('player').value=drops[0]?.person||'';member();preview()
}
