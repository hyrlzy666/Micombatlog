import http from 'node:http'
import {spawn} from 'node:child_process'
import {readFileSync, mkdirSync, existsSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
import {createHash,randomBytes} from 'node:crypto'
import {networkInterfaces} from 'node:os'
import {fileURLToPath} from 'node:url'
import {DatabaseSync} from 'node:sqlite'
import {recognize} from './recognition.mjs'
import {item,image,search,catalog,spellInfo} from './wowhead.mjs'
import QRCode from 'qrcode'
import {simulate,wcl} from './simulate.mjs'
import {selectBook,renderReport,printReport} from './report.mjs'
import {talentCatalog,talentIcon} from './talents.mjs'
import {validate} from './public/model.mjs'
import {createCombatWatch} from './combat-watch.mjs'
import {localFloor} from './map-textures.mjs'

process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const port=Number(process.env.PORT || 49327)
const dir=process.env.BOOK_DIR||'data'
mkdirSync(dir,{recursive:true})
const db=new DatabaseSync(dir+'/guild.sqlite')
db.exec("CREATE TABLE IF NOT EXISTS book (id INTEGER PRIMARY KEY, rev INTEGER, content TEXT); INSERT OR IGNORE INTO book VALUES(1,0,'{\"guild\":\"我的公会\",\"raids\":[]}')")
const current=db.prepare('SELECT * FROM book WHERE id=1')
const save=db.prepare('UPDATE book SET content=?,rev=rev+1 WHERE id=1 AND rev=?')
db.exec('CREATE TABLE IF NOT EXISTS replays (key TEXT PRIMARY KEY, created INTEGER, data BLOB)')
const watcher=createCombatWatch(db)
const files=new Map()
files.set('/replay-maps.mjs','public/replay-maps.mjs')
files.set('/enchants.mjs','public/enchants.mjs')
for(const name of ['replay-analysis.mjs','replay-analysis-ui.mjs','replay-mechanics.mjs'])files.set('/'+name,'public/'+name)
for(const key of ['1584-1','1584-2','2159-1'])files.set('/maps/'+key+'.jpg','public/maps/'+key+'.jpg')
for(const name of ['auction.mjs','auction-ui.mjs'])files.set('/'+name,'public/'+name)
for(const name of ['replay-report.mjs','replay-report-ui.mjs','replay-report.css'])files.set('/'+name,'public/'+name)
for(const name of ['replay.mjs','replay-log.mjs','replay-stats.mjs','replay.css','talent.mjs','talent-ui.mjs','talent-index.mjs'])files.set('/'+name,'public/'+name)
for(const key of ['warrior','paladin','shaman','hunter','priest','druid','mage','rogue','warlock'])files.set('/classes/'+key+'.jpg','public/classes/'+key+'.jpg')
for(const name of ['index.html','style.css','app.mjs','model.mjs','review.mjs','valley.png','gear.mjs','players.mjs','raid-log.mjs','share-report.mjs','forecast.mjs','predict-ui.mjs','items.mjs','extra.css','crest.svg'])files.set('/'+name,'public/'+name)
const icons='layout-dashboard swords coins clapperboard smartphone settings plus chevron-down calendar-days users arrow-down-left arrow-up-right wallet chest chevron-right pencil download search x trash-2 upload video file-text play circle-check shield check clock-3 history rotate-ccw skip-back skip-forward scan-text folder-open list-filter chart-pie archive book-open menu ellipsis flag circle-help scroll-text arrow-left share-2'.split(' ')
const sprite='<svg xmlns="http://www.w3.org/2000/svg">'+icons.map(i=>{
  const path='node_modules/lucide-static/icons/'+(i==='chest'?'package-open':i)+'.svg'
  if(!existsSync(path)) {console.error('Missing icon',i);return ''}
  return '<symbol id="'+i+'" viewBox="0 0 24 24">'+readFileSync(path,'utf8').split(/<svg[^>]*>/)[1].replace('</svg>','</symbol>')
}).join('')+'</svg>'
const addresses=()=>Object.values(networkInterfaces()).flat().filter(i=>i.family==='IPv4'&&!i.internal&&/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address)).sort((a,b)=>Number(b.address.startsWith('192.168'))-Number(a.address.startsWith('192.168'))).map(i=>i.address)
let shared,keys={}
function stopShare(){
  keys={}
  if(shared){shared.close();shared.closeAllConnections();shared=null}
}
async function request(req,res){
  const local=req.socket.localAddress==='127.0.0.1'
  const hosts=[req.socket.localAddress,...local?['localhost']:[]].map(h=>h+':'+port)
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; worker-src 'self' blob:; media-src 'self' blob:; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('X-Content-Type-Options','nosniff')
  function send(code,body,type='application/json; charset=utf-8'){
    res.writeHead(code,{'Content-Type':type})
    res.end(type.startsWith('application/json')?JSON.stringify(body):body)
  }
  if(!hosts.includes(req.headers.host)||req.headers.origin&&req.headers.origin!=='http://'+req.headers.host)return send(403,{})
  const path=req.url.split('?')[0].replace(/^\/$/,'/index.html')
  if(req.method==='GET'){
    if(path.startsWith('/maps/')&&!files.has(path)){
      const png=localFloor(path,watcher.status().dir)
      if(!png)return send(404,{error:'未找到对应的本地楼层图'})
      return send(200,png,'image/png')
    }
    if(/^\/icon\/[1-9]\d{0,6}$/.test(path)){
      const bytes=await image(Number(path.slice(6)))
      res.setHeader('Cache-Control','private,max-age=86400')
      return send(200,bytes,'image/jpeg')
    }
    if(/^\/talent-icon\/\d{1,7}$/.test(path)){
      try{
        const bytes=await talentIcon(Number(path.split('/').pop()))
        res.setHeader('Cache-Control','private,max-age=86400')
        return send(200,bytes,'image/jpeg')
      }catch{return send(404,{error:'暂无天赋图标'})}
    }
    if(path==='/icons.svg')return send(200,sprite,'image/svg+xml')
    if(files.has(path)){
      const ext=path.split('.').pop()
      if(ext==='png'||ext==='jpg')res.setHeader('Cache-Control','private,max-age=86400')
      if(ext==='jpg')return send(200,readFileSync(files.get(path)),'image/jpeg')
      return send(200,readFileSync(files.get(path)),{png:'image/png',html:'text/html; charset=utf-8',css:'text/css',js:'text/javascript',mjs:'text/javascript',gz:'application/octet-stream',svg:'image/svg+xml'}[ext])
    }
  }
  const role=local?'host':Object.keys(keys).find(k=>req.headers.authorization==='Bearer '+keys[k])
  if(!role)return send(401,{error:'连接已失效，请在电脑端重新扫码'})
  if(req.method==='GET'&&/^\/api\/spell-icon\/[1-9]\d{0,6}$/.test(path)){
    try{
      return send(200,await spellInfo(Number(path.split('/').pop())))
    }catch{return send(502,{error:'暂无技能资料'})}
  }
  if(req.method==='GET'&&path.startsWith('/api/items')){
    try{
      if(path==='/api/items')return send(200,await catalog())
      if(path==='/api/items/search')return send(200,await search(new URL(req.url,'http://localhost').searchParams.get('q')))
      if(/^\/api\/items\/[1-9]\d{0,6}$/.test(path))return send(200,await item(Number(path.split('/').pop())))
    }catch(e){return send(502,{error:e.status===404?'Wowhead 无限服没有该物品':'Wowhead 暂时无法访问，稍后重试'})}
  }
  if(path==='/api/talents'&&req.method==='GET'){
    try{return send(200,await talentCatalog())}catch{return send(502,{error:'Wowhead 天赋资料暂不可用'})}
  }
  if(path==='/api/book'&&req.method==='GET'){
    const {rev,content}=current.get()
    return send(200,{rev,role,watch:local?watcher.status():undefined,book:req.headers['x-rev']===String(rev)?null:JSON.parse(content)})
  }
  if(path==='/api/watch'&&!local)return send(403,{error:'仅限开服电脑管理自动监听'})
  if(path==='/api/watch'&&req.method==='GET')return send(200,watcher.status())
  if(req.method==='GET'&&/^\/api\/replay\/[a-f0-9]{64}$/.test(path)){
    const key=path.split('/').pop()
    if(!JSON.parse(current.get().content).raids.some(r=>r.pulls?.some(p=>p.key===key)))return send(404,{error:'本场复盘未关联活动'})
    const replay=db.prepare('SELECT data FROM replays WHERE key=?').get(key)
    if(!replay)return send(404,{error:'本机缺少回放数据，请从团队总览补录日志'})
    res.writeHead(200,{'Content-Type':'application/json','Content-Encoding':'gzip'})
    return res.end(replay.data)
  }
  if(req.method!=='POST'||req.headers['content-type']!=='application/json'||role==='view')return send(403,{error:'当前连接仅可查看'})
  const replay=path==='/api/replay'
  if(replay&&!local)return send(403,{error:'请在开服电脑导入战斗日志'})
  const chunks=[]
  let size=0
  for await(const chunk of req){
    size+=chunk.length
    if(replay&&size>64*1024*1024)return send(413,{error:"单场复盘超过 64 MB"})
    if(!replay&&size>8*1024*1024)return send(413,{error:'账本超过 8 MB，请导出存档'})
    chunks.push(chunk)
  }
  const bytes=Buffer.concat(chunks)
  const body=JSON.parse(bytes.toString())
  if(path==='/api/watch')return send(200,await watcher.configure(body))
  if(replay){
    if(!Array.isArray(body.players)||!Array.isArray(body.enemies))throw Error('复盘数据无效')
    const key=createHash('sha256').update(bytes).digest('hex')
    db.prepare('INSERT INTO replays VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET created=excluded.created').run(key,Date.now(),gzipSync(bytes,{level:2}))
    return send(200,{key})
  }
  if(path==='/api/wcl'){
    if(!local)return send(403,{error:'仅限开服电脑连接 WCL'})
    return send(200,await wcl(body))
  }
  if(path==='/api/simulate')return send(200,await simulate(body))
  if(path==='/api/report'){
    const stored=current.get()
    if(stored.rev!==body.rev)return send(409,{error:'账本有更新，请关闭窗口刷新后再生成'})
    const book=selectBook(JSON.parse(stored.content),body)
    const pdf=body.format==='pdf'
    const {html,missing}=await renderReport(book,{money:body.money===true,changes:body.changes===true,pdf})
    const content=pdf?await printReport(html):html
    res.setHeader('Content-Disposition','attachment; filename="RaidReport.'+(pdf?'pdf':'html')+'"')
    res.setHeader('X-Missing-Items',String(missing))
    return send(200,content,pdf?'application/pdf':'text/html; charset=utf-8')
  }
  if(path==='/api/recognize'){
    if(!['host','model'].includes(role)||body.consent!==true)return send(403,{error:'当前连接未授权使用账号模型'})
    const controller=new AbortController()
    res.on('close',()=>controller.abort())
    return send(200,{rows:await recognize(body,controller.signal)})
  }
  if(path==='/api/book'){
    validate(body.book)
    if(!save.run(JSON.stringify(body.book),body.rev).changes)return send(409,{error:'账目已被其他设备更新。本次未写入，请刷新后重新操作。'})
    // Keep unfinished imports for a day. Remove stale, unreferenced previews on subsequent saves.
    db.prepare("DELETE FROM replays WHERE created<? AND key NOT IN (SELECT json_extract(p.value,'$.key') FROM book, json_each(book.content,'$.raids') r, json_each(r.value,'$.pulls') p)").run(Date.now()-86400000)
    return send(200,{rev:body.rev+1})
  }
  if(local&&path==='/api/stop'&&body.stop===true){
    stopShare()
    send(200,{ok:true})
    setTimeout(()=>process.exit(0),400)
    return
  }
  if(local&&path==='/api/share'){
    const {address,action,access}=body
    if(action==='stop')stopShare()
    if(action==='start'){
      if(!addresses().includes(address)||!['view','edit','model'].includes(access))throw Error('请选择有效的局域网地址')
      if(shared?.address()?.address!==address){
        stopShare()
        const s=http.createServer(handler)
        await new Promise((ok,fail)=>s.once('error',fail).listen(port,address,ok))
        shared=s
      }
      keys[access]??=randomBytes(24).toString('hex')
    }
    const url=shared&&keys[access]?'http://'+shared.address().address+':'+port+'/#'+keys[access]:null
    return send(200,{addresses:addresses(),active:shared?.address()?.address,url,qr:url?await QRCode.toDataURL(url,{width:260,margin:2}):null})
  }
  send(404,{})
}
const handler=(req,res)=>request(req,res).catch(e=>{
  if(!res.headersSent)res.writeHead(400,{'Content-Type':'application/json'})
  res.end(JSON.stringify({error:e.code?'操作未完成，请检查地址或磁盘空间':e.message}))
})
http.createServer(handler).on('error',e=>{
  console.error(e.code==='EADDRINUSE'?'端口 '+port+' 已占用。本次未启动。请先关闭旧版账簿，或检查 http://127.0.0.1:'+port:e.message)
  process.exitCode=1
}).listen(port,'127.0.0.1',()=>{
  watcher.start()
  const url='http://127.0.0.1:'+port+'/'
  if(process.argv.includes('--desktop')){
    process.stdin.once('end',()=>{stopShare();process.exit(0)})
    process.stdin.resume()
  }
  console.log('MCL(micombatlog)已启动 '+url+'  关闭此窗口将停止服务。')
  if(process.platform==='win32'&&process.argv.includes('--open')&&process.env.RAID_NO_OPEN!=='1'){
    const open=spawn('explorer.exe',[url],{stdio:'ignore',windowsHide:true})
    open.on('error',()=>console.log('请在浏览器打开 '+url))
    open.unref()
  }
})
