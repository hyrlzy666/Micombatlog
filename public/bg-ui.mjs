import {parseBG,bgRecord,maxBGSize} from './bg-data.mjs'
import {gold} from './model.mjs'

export function importBG({$,esc,raid,source,sample,modal,commit,uid,items,go}){
 const target=raid()
 const keys=new Set(source().raids.flatMap(r=>r.rows.map(e=>e.sourceKey)).filter(Boolean))
 let batch,version=0
 modal('插件存档导入',`<div id="bgPanel">
  <b>写入 ${esc(target.name)} · ${target.date}</b>
  ${sample()?'<p class="warn">当前为临时演示。正式记账请先新建活动。</p>':''}
  <p>在清表前用 /reload 或正常退出游戏，选择 WTF / Account / 账号 / SavedVariables 下的 BGNext.lua。可尝试同格式的 BGLite.lua。</p>
  <label class="file">选择 .lua 存档<input type="file" id="bgFile" accept=".lua"></label>
  <p>在此设备读取文件，只保存你确认的数据。装备资料按物品 ID 查询 Wowhead。</p>
  <div id="bgChoice"></div><div id="bgPreview"></div>
 </div>`,d=>{
  if(!batch)throw Error('请先选择存档')
  const selected=batch.rows.flatMap((row,i)=>{
   if(!d['take'+i])return []
   if(keys.has(row.sourceKey))throw Error('这条记录已导入')
   if(row.kind!=='loot'&&!d.cashier)throw Error('请确认记录角色代表公会收付款，或取消勾选金币交易')
   return [bgRecord(row,row.kind==='loot'?d['owner'+i]:row.person,uid,items.known.get(row.itemId))]
  })
  if(!selected.length&&!d.addRoster)throw Error('请至少选择一条新记录或参团名单')
  return commit(book=>{
   const r=book.raids.find(r=>r.id===target.id)
   if(d.addRoster)r.members=[...new Set([...r.members,...batch.members])]
   r.rows.unshift(...selected)
  },false,()=>go('home'))
 },'确认导入')
 const file=$('#bgFile'),choice=$('#bgChoice'),preview=$('#bgPreview'),save=$('dialog [type=submit]')
 save.disabled=true
 file.onchange=async()=>{
  const f=file.files[0],v=++version
  batch=null;choice.textContent='';preview.textContent='';save.disabled=true;$('#error').hidden=true
  if(!f)return
  try{
   if(f.size>maxBGSize)throw Error('请选择 16 MB 以内的存档')
   const text=await f.text()
   if(v!==version||!file.isConnected)return
   const batches=parseBG(text)
   choice.innerHTML='<label>来源团本<select id="bgSelect">'+batches.map((b,i)=>`<option value="${i}">${esc(b.name)} · ${b.date||'日期未知'} ${esc(b.realm)} · ${b.rows.length} 条</option>`).join('')+'</select></label>'
   const select=$('#bgSelect')
   select.value=String(Math.max(0,batches.findIndex(b=>target.name.includes(b.name)&&target.date===b.date)))
   select.onchange=()=>{batch=batches[+select.value];render()}
   select.onchange()
  }catch(e){choice.textContent=e.message}
 }
 function render(){
  $('#error').hidden=true
  const {rows,members,date,name,warnings}=batch
  const fresh=members.filter(m=>!target.members.includes(m))
  const differs=target.date!==date||!target.name.includes(name)
  const money=rows.some(r=>r.kind!=='loot')
  preview.innerHTML=`${differs?'<p class="warn">团本名称或日期与当前活动不一致，请核实后逐条选择。</p>':''}
   ${warnings.map(w=>'<p class="warn">'+esc(w)+'</p>').join('')}
   ${members.length?`<label class="bgCheck"><input type="checkbox" name="addRoster" ${fresh.length?'':'disabled'}>合并参团名单 · 新增 ${fresh.length} 人</label><p>${esc(members.join('、'))}</p>`:''}
   <p>拾取人和买家仅供核对。获得者留空会记为待分配。标价和欠款不计入流水。</p>
   ${money?'<label class="bgCheck"><input type="checkbox" name="cashier">确认记录角色代表公会收付款</label><p>公会收款对应团员支出，付款对应团员收入。仅含记录角色的交易，金额精确到整金。待核对项需逐笔勾选。</p>':'<p>没有匹配的已完成金币交易。</p>'}
   <datalist id="bgNames">${[...new Set([...members,...target.members])].map(m=>'<option value="'+esc(m)+'"></option>').join('')}</datalist>
   ${rows.map((e,i)=>{
    const loot=e.kind==='loot',duplicate=keys.has(e.sourceKey)
    const review=e.review||differs||e.stamp.slice(0,10)!==target.date
    const title=loot?items.cell(e.itemId,'icon')+' '+esc(e.name)+' × '+e.qty+' · '+esc(e.boss):
     (e.kind==='in'?'公会收款 +':'公会付款 −')+gold(e.amount)+' G · '+esc(e.person)
    return `<div class="bgRow"><label class="bgCheck"><input type="checkbox" name="take${i}" ${duplicate?'disabled':review?'':'checked'}>
      <span><b>${title}</b><small>${duplicate?'已导入 · ':review?'待核对 · ':''}${e.stamp||'时间未知'} ${esc(e.note)}</small></span></label>
      ${loot&&!duplicate?`<label>获得者<input name="owner${i}" maxlength="80" list="bgNames" value="${esc(e.person||'')}" placeholder="待分配"></label>`:''}</div>`
   }).join('')}
   <p id="bgCount" class="warn"></p>`
  preview.onchange=()=>{
   const n=preview.querySelectorAll('input[name^=take]:checked').length
   save.disabled=!n&&!preview.querySelector('[name=addRoster]:checked')
   $('#bgCount').textContent='已选 '+n+' / '+rows.length+' 条记录'
  }
  preview.onchange()
  items.hydrate()
 }
}
