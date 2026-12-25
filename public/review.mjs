import {clock,gold} from './model.mjs'
export function setupReview({$,icon,btn,esc,toast,entry,raid,can,sample,model,infer}){
 const root=$('#review')
 root.innerHTML=`<div class="notice">识别使用开服电脑登录的 ChatGPT 账号模型。只发送经确认的选区截图或文字，请先取得相关成员许可。</div><section class="panel bgLaunch"><div><h2>${icon('coins')}BGNext 插件存档</h2><p>核对掉落、获得者和金币交易</p></div><div class="actions">${btn('predict','swords','WCL 跑分预测','small')}${btn('bgImport','upload','导入存档','glass')}</div></section><div id="tip"></div><div class="reviewgrid">
 <div><section class="panel"><div class="panelhead"><h2>${icon('clapperboard')}录像复盘</h2><label class="file">${icon('folder-open')}选择录像<input type="file" id="movie" accept="video/*,.mkv"></label></div>
 <div id="stage"><div class="empty">${icon('video')}打开 Warcraft Recorder 的本地录像<small>推荐 MP4 / H.264 · 视频不会上传</small></div><video controls playsinline hidden></video><div id="crop" hidden><i></i></div></div>
 <div class="body"><div id="filename"></div><div class="actions playback">${btn('back','skip-back','5 秒','glass')}${btn('forward','skip-forward','5 秒','glass')}<select id="speed" aria-label="播放速度"><option>1×</option><option>1.5×</option><option>2×</option><option>0.5×</option></select><strong id="timestamp">00:00:00</strong></div>
 <div class="actions recorder">${btn('markloot','swords','记掉落','primary')}${btn('markmoney','coins','记收支','glass')}${btn('crop','scan-text','框选聊天区','glass')}</div>
 <div id="ocrTools" hidden><p>暂停后在画面上拖动框选聊天区。仅选区截图发送给当前账号模型。连续识别会从当前时间起每 5 秒取一帧。</p>
 <div class="actions">${btn('scan','','识别当前帧','small')}${btn('scanMore','','扫描后 1 分钟','small')}${btn('cancelScan','','结束识别','glass')}</div><p id="progress"></p></div></div></section>
 <section class="panel logs"><div class="panelhead"><h2>${icon('file-text')}日志与文字</h2><label class="file">${icon('upload')}选择日志<input type="file" id="logs" accept=".txt,.log"></label></div>
 <div class="body"><div class="notice">${btn('gearImport','shield','按战斗导入装备快照','small')}</div><p>可直接粘贴拾取消息，或选择聊天日志。战斗日志可用 ENCOUNTER_END 筛选首领事件，通常缺少装备归属和收支。先在本地预览，点击识别才会发送。</p>
 <input id="me" placeholder="我的角色名（用于替换「你」）" maxlength="80">
 <input id="keyword" placeholder="选文件前可填筛选词，如 ENCOUNTER_END"><textarea id="raw" maxlength="16000" rows="4" placeholder="晚风获得了物品：[龙牙坠饰]。&#10;你获得了 2 金币 30 银币"></textarea>
 <div class="actions">${btn('parse','list-filter','用账号模型识别','small')}<button type="button" class="glass" id="cancelText" data-a="cancelScan" hidden>取消识别</button>${btn('clearRaw','','清空文字','ghost')}</div><p id="logInfo"></p></div></section></div>
 <aside><section class="panel"><div class="panelhead"><h2>${icon('scan-text')}待核对 <span class="count" id="num">0</span></h2>${btn('clear','','清空','ghost')}</div><div class="body"><p>逐条检查后再保存。个人拾取的金币不会自动计入公会收入。连续画面的相同候选会合并。</p><div id="candidates"></div></div></section>
 <section class="panel"><div class="panelhead"><h2>${icon('flag')}复盘标记</h2></div><div class="body" id="marks"></div></section></aside></div>`
 const v=$('video'),crop=$('#crop'),box=$('#crop i')
 let movie='',url='',pending,items=[],area,controller,job=0,session=0
 const point=()=>movie&&v.readyState>=1?{file:movie,at:Math.floor(v.currentTime*100)/100}:{}
 const pause=()=>v.pause()
 const jump=(file,at)=>{
   if(movie===file&&v.readyState>=1){pause();v.currentTime=at;$('#stage').scrollIntoView({block:'center'})}
   else {pending={file,at};toast('请在本设备打开 '+file+'，将定位到 '+clock(at));$('#filename').textContent='等待打开 '+file+' · '+clock(at)}
 }
 function refresh(){
  $('#tip').innerHTML=sample()?'<div class="notice">演示活动只供试用。请先新建活动，再导入正式记录。</div>':''
  const marks=raid().rows.filter(e=>e.file).sort((a,b)=>a.at-b.at)
  $('#marks').innerHTML=marks.map(e=>`<button class="pick" data-mark="${esc(e.id)}">${icon('play')}<div>${esc(e.name)}<small>${esc(e.file)}</small></div><span>${clock(e.at)}</span></button>`).join('')||'<p>打开录像后记一笔，即可从这里跳回对应画面。</p>'
  $('#num').textContent=items.length
  $('#candidates').innerHTML=items.map((e,i)=>`<div class="candidate"><div><b>${esc(e.name||e.boss)}</b><small>${esc([e.kind==='boss'?'击杀':e.kind==='loot'?'掉落 ×'+e.qty:(e.kind==='in'?'收入 ':'支出 ')+gold(e.amount)+' G',e.person,e.file?clock(e.at):e.time].filter(Boolean).join(' · '))}</small><small>${esc(e.evidence)}</small></div><button data-index="${i}" class="small">${e.kind==='boss'?'补掉落':'核对'}</button><button data-skip="${i}" class="ghost" title="忽略">${icon('x')}</button></div>`).join('')||'<div class="empty">暂无待核对记录</div>'
 }
 function stop(){job++;controller?.abort();controller=null;$('[data-a="parse"]').disabled=false;$('#cancelText').hidden=true;$('#logInfo').textContent='';crop.hidden=true;$('#ocrTools').hidden=true;$('#progress').textContent='';v.controls=true;$('[data-a="scan"]').disabled=$('[data-a="scanMore"]').disabled=false}
 function reset(){
   stop();pause();session++;items=[];pending=null;movie='';v.removeAttribute('src');v.load();v.hidden=true;$('#stage .empty').hidden=false
   if(url)URL.revokeObjectURL(url)
   $('#raw').value=$('#filename').textContent=$('#logInfo').textContent='';$('#timestamp').textContent='00:00:00'
 }
 $('#movie').onchange=e=>{
   const file=e.target.files[0];if(!file)return
   e.target.value='';stop();pause()
   if(url)URL.revokeObjectURL(url)
   movie=file.name;v.hidden=false;$('#stage .empty').hidden=true;v.src=url=URL.createObjectURL(file)
   $('#filename').textContent=movie;v.playbackRate=parseFloat($('#speed').value)
 }
 v.onloadedmetadata=()=>{if(pending?.file===movie){v.currentTime=pending.at;pending=null}}
 v.onerror=()=>{if(movie)toast('无法播放此编码，请使用浏览器支持的 MP4（H.264）录像')}
 v.ontimeupdate=()=>$('#timestamp').textContent=clock(v.currentTime||0)
 $('#speed').onchange=e=>v.playbackRate=parseFloat(e.target.value)
 function paint(){Object.assign(box.style,{left:area.x*100+'%',top:area.y*100+'%',width:area.w*100+'%',height:area.h*100+'%'})}
 function pos(e){const r=crop.getBoundingClientRect();return [Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))]}
 let start
 crop.onpointerdown=e=>{crop.setPointerCapture(e.pointerId);start=pos(e)}
 crop.onpointermove=e=>{if(!start)return;const [x,y]=pos(e);area={x:Math.min(x,start[0]),y:Math.min(y,start[1]),w:Math.abs(x-start[0]),h:Math.abs(y-start[1])};paint()}
 crop.onpointercancel=crop.onpointerup=()=>start=null
 $('#logs').onchange=async e=>{
   const file=e.target.files[0];if(!file)return;e.target.value=''
   const run=session
   const keyword=$('#keyword').value.trim()
   const reader=file.stream().pipeThrough(new TextDecoderStream()).getReader()
   let out='',tail='',truncated=false
   $('#logInfo').textContent='正在本地准备预览…'
   try{
    while(true){
     const {done,value}=await reader.read()
     if(run!==session){await reader.cancel();return}
     const lines=(tail+(value||'')).split(/\r?\n/)
     tail=done?'':lines.pop().slice(-16000)
     for(const line of lines)if(!keyword||line.includes(keyword)){
      out+=line+'\n'
      if(out.length>16000){truncated=true;break}
     }
     if(truncated){await reader.cancel();break}
     if(done)break
    }
    $('#raw').value=out.slice(0,16000)
    $('#logInfo').textContent=!out?'未找到内容，请调整筛选词后重新选择。':truncated?'仅预览前 16000 字。请缩小范围或分段粘贴。':'请检查预览，移除无关信息后再发送。'
   }catch{$('#logInfo').textContent='日志读取失败，请使用 UTF-8 文本。'}
 }
 function frame(a){
   const w=a.w*v.videoWidth,h=a.h*v.videoHeight,scale=Math.min(2,1440/w,900/h)
   const canvas=document.createElement('canvas');canvas.width=w*scale;canvas.height=h*scale
   canvas.getContext('2d').drawImage(v,a.x*v.videoWidth,a.y*v.videoHeight,w,h,0,0,canvas.width,canvas.height)
   return canvas.toDataURL('image/jpeg',.91)
 }
 async function scan(multi,logs=false){
   if(!model())return toast('请使用电脑或「编辑并可用模型」二维码')
   if(controller)return toast('已有任务正在进行')
   if(!logs&&(!area||area.w<0.03||area.h<0.01))return toast('请重新框选聊天区')
   const text=logs?$('#raw').value.trim():''
   if(logs&&(!text||text.length>16000))return toast('请输入 1 至 16000 字的日志内容')
   const from=v.currentTime,a={...area},progress=$(logs?'#logInfo':'#progress')
   const n=logs?0:multi&&Number.isFinite(v.duration)?Math.max(1,Math.min(13,Math.ceil((v.duration-from)/5))):1
   if(!confirm('将把'+(logs?'预览内的 '+text.length+' 字文字':n+' 张选区截图')+'和填写的自身角色名发送给本机 Codex 登录的 ChatGPT 账号模型，消耗账号额度。请确认已获相关玩家许可。继续吗？'))return
   const run=++job,frames=[],points=[]
   controller=new AbortController()
   $('[data-a="scan"]').disabled=$('[data-a="scanMore"]').disabled=$('[data-a="parse"]').disabled=true
   $('#cancelText').hidden=!logs
   try{
     for(let i=0;i<n;i++){
       if(i)await new Promise((ok,fail)=>{const t=setTimeout(()=>fail(Error('视频定位超时')),8000);v.addEventListener('seeked',()=>{clearTimeout(t);ok()},{once:true});v.currentTime=from+i*5})
       if(run!==job)return
       frames.push(frame(a));points.push(point())
     }
     progress.textContent='正在通过当前账号模型识别，请稍候…'
     const data=await infer({text,frames,self:$('#me').value.trim(),consent:true},controller.signal)
     if(run!==job)return
     for(const r of data.rows)items.push({...r,...points[r.frame]})
     refresh()
     progress.textContent=data.rows.length?'新增 '+data.rows.length+' 条候选，请核对后保存。':'没有识别到明确记录，请检查文本或选区。'
   }catch(e){if(run===job)progress.textContent=e.message||'模型识别失败'}
   finally{if(run===job){controller=null;$('[data-a="scan"]').disabled=$('[data-a="scanMore"]').disabled=$('[data-a="parse"]').disabled=false;$('#cancelText').hidden=true}}
 }
 root.addEventListener('click',e=>{
   const b=e.target.closest('button');if(!b)return
   const {a,index,skip,mark}=b.dataset
   if(mark){const m=raid().rows.find(e=>e.id===mark);jump(m.file,m.at);return}
   if(skip!=null){items.splice(+skip,1);refresh();return}
   if(index!=null){
     if(!can())return toast('当前连接仅可查看')
     pause();const item=items[index]
     if(item.file)jump(item.file,item.at)
     entry(item.kind==='boss'?'loot':item.kind,item,raid().id,()=>{items=items.filter(e=>e!==item);refresh()})
     return
   }
   if(a==='clear'){if(!items.length||confirm('清空待核对记录？')){items=[];refresh()}}
   if(a==='clearRaw'){$('#raw').value=''}
   if(a==='parse')scan(false,true)
   if(a==='cancelScan')stop()
   if(a==='scan'||a==='scanMore')scan(a==='scanMore')
   if(!['markloot','markmoney','crop','back','forward'].includes(a))return
   if(!movie||v.readyState<2)return toast('请先选择可播放的本地录像')
   if(a==='back'||a==='forward'){stop();v.currentTime=Math.max(0,v.currentTime+(a==='back'?-5:5));return}
   pause()
   if(a==='crop'){
    if(!crop.hidden){stop();return}
    crop.hidden=$('#ocrTools').hidden=false;v.controls=false
    area={x:.01,y:.63,w:.42,h:.32};paint();return
   }
   if(!can())return toast('当前连接仅可查看')
   entry(a==='markloot'?'loot':'in',point())
 })
 return {jump,refresh,pause,reset}
}

