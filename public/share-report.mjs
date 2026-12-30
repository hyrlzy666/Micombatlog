export function shareReport({$,esc,modal,toast,book,demo,selected,rev,token}){
 const dlg=$('dialog')
 const both=book.raids.length>1
 const options=book.raids.map(r=>`<option value="${r.id}" ${r.id===selected?'selected':''}>${r.date} · ${esc(r.name)}</option>`).join('')
 let url,job
 modal('分享离线战报',`<div id="reportBox">
  <label class="exportScope">活动范围<select name="raid">${options}${both?`<option value="" ${selected===null?'selected':''}>全部活动 · ${book.raids.length} 场汇总</option>`:''}</select></label>
  <div class="exportTypes">
   <label><input type="radio" name="format" value="pdf" checked><b>手机 PDF</b><small>适合发群，直接翻页看明细和装备属性</small></label>
   <label><input type="radio" name="format" value="html"><b>交互 HTML</b><small>用浏览器打开，点装备或团员展开详情</small></label>
  </div>
  <label class="option"><input type="checkbox" name="money" checked>包含公会流水和个人收支</label>
  <label class="option"><input type="checkbox" name="changes" checked>包含战斗间的装备变化</label>
  ${book.raids.some(r=>r.projections?.length)?'<label class="option"><input type="checkbox" name="forecast" checked>包含 DPS 预测、配装对比和排名</label>':''}
  <p>文件包含团员名、掉落和首领记录，不含备注、录像、访问密钥。战报离线可看，转发后无法撤回或同步更新。</p>
  ${demo?'<p class="warn">当前是演示活动，文件会标注演示数据。</p>':''}
  <div id="reportReady" aria-live="polite" hidden></div>
 </div>`,generate,'生成战报')
 const box=$('#reportBox'),ready=$('#reportReady'),submit=$('dialog [type=submit]')
 function reset(){
  job?.abort()
  job=null
  if(url){
   const old=url
   setTimeout(()=>URL.revokeObjectURL(old),60000)
   url=null
  }
  ready.hidden=true;ready.replaceChildren()
  submit.hidden=false;submit.disabled=false;submit.textContent='生成战报'
 }
 box.onchange=reset
 dlg.addEventListener('close',reset,{once:true})
 async function generate(d){
  if(job||url)return
  const controller=job=new AbortController()
  submit.disabled=true;submit.textContent='生成中…'
  $('#error').hidden=true
  try{
   const payload={rev,raid:d.raid||null,format:d.format,money:!!d.money,changes:!!d.changes,forecast:!!d.forecast}
   if(demo)payload.demo=book
   const res=await fetch('/api/report',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(payload),signal:controller.signal})
   if(!res.ok)throw Error((await res.json()).error||'生成失败')
   const blob=await res.blob()
   if(job!==controller||!box.isConnected||!dlg.open)return
   const raid=book.raids.find(r=>r.id===d.raid)
   const base=(raid?raid.date+'-'+raid.name:'全部活动').replace(/[<>:"/\\|?*\x00-\x1f]/g,'-')
   const name='MCL 战报-'+(demo?'演示-':'')+base+'.'+d.format
   url=URL.createObjectURL(blob)
   const missing=Number(res.headers.get('X-Missing-Items'))
   ready.hidden=false
   ready.innerHTML=`<b>${esc(name)}</b><p>已生成 · ${Math.ceil(blob.size/1024)} KB · 下载后可直接转发文件。</p>
   ${missing?`<p class="warn">${missing} 件物品的图标或属性暂缺，保留物品编号。</p>`:''}
   <div class="actions"><a class="primary" href="${url}" download="${esc(name)}">下载 ${d.format.toUpperCase()}</a><a class="glass" href="${url}" target="_blank" rel="noopener">预览</a></div>`
   if(navigator.canShare&&navigator.share&&typeof File==='function'){
    const files=[new File([blob],name,{type:blob.type.split(';')[0]})]
    if(navigator.canShare({files})){
     const button=document.createElement('button')
     button.type='button';button.className='glass';button.textContent='系统分享'
     button.onclick=async()=>{try{await navigator.share({files})}catch(e){if(e.name!=='AbortError')toast('无法直接分享，请先下载后转发文件')}}
     ready.querySelector('.actions').append(button)
    }
   }
   submit.hidden=true
   ready.scrollIntoView({block:'nearest'})
  }catch(e){
   if(controller===job){reset();toast(e.message)}
  }finally{if(controller===job)job=null}
 }
}
