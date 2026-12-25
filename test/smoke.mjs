import {chromium} from 'playwright-core'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'
const dir='.test-'+Date.now()
mkdirSync(dir)
const test=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'49329',BOOK_DIR:dir},stdio:['ignore','pipe','inherit']})
const url='http://127.0.0.1:49329'
let browser
try{
await once(test.stdout,'data')
browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--disable-accelerated-video-encode']})
const p=await browser.newPage({viewport:{width:1440,height:960}})
p.on('pageerror',e=>console.error('Page error',e))
p.on('console',m=>{if(m.type()==='error')console.log(m.text())})
p.on('dialog',d=>d.accept())
p.setDefaultTimeout(6000)
const click=a=>p.locator('[data-a="'+a+'"]:visible').first().click(),fill=(k,v)=>p.locator('dialog [name="'+k+'"]').fill(v)
async function save(){
 await p.locator('dialog [type=submit]').click()
 try{await p.waitForSelector('dialog',{state:'hidden'})}catch(e){console.log(await p.locator('#error').textContent(),await p.locator('dialog :invalid').count());throw e}
}
await p.goto(url)
await p.waitForSelector('h1')
await p.waitForLoadState('networkidle')
await p.screenshot({path:'.test-desktop.png',fullPage:true})
for(const width of [1024,768,390,320]){
 await p.setViewportSize({width,height:844})
 if(width===390)await p.screenshot({path:'.test-mobile.png',fullPage:true})
 assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth),'overflow '+width)
}
await p.setViewportSize({width:390,height:844})
await click('new');await fill('guild','测试团');await fill('name','深穴');await fill('names','测试甲 测试乙');await save()
await click('addloot');await fill('name','测试肩甲');await fill('person','测试甲');await save()
await click('addmoney');await fill('name','材料');await fill('amount','10.1234');await save()
await click('addmoney');await p.locator('select[name=kind]').selectOption('out');await fill('name','修理');await fill('amount','2.03');await save()
await p.reload();await p.waitForSelector('h1')
assert((await p.locator('.amber strong').innerText()).includes('8.0934'))
await click('money');await p.locator('#q').fill('材料');assert.equal(await p.locator('#results .row').count(),1)
await click('loot');await p.locator('.lootList button').first().click();await fill('qty','2');await save()
await click('home')
await click('share');await p.waitForSelector('#ip');await click('close')
await click('review')
await p.screenshot({path:'.test-review.png',fullPage:true})
await p.evaluate(async()=>{
 const canvas=document.createElement('canvas');canvas.width=960;canvas.height=540
 const c=canvas.getContext('2d'),stream=canvas.captureStream(15),rec=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8'})
 const data=[]
 rec.ondataavailable=e=>data.push(e.data)
 const finished=new Promise(ok=>rec.onstop=ok)
 rec.start()
 for(let i=0;i<15;i++){
  stream.getVideoTracks()[0].requestFrame()
  c.fillStyle='#121923';c.fillRect(0,0,960,540);c.fillStyle='#fff';c.font='24px Microsoft YaHei'
  c.fillText('测试甲获得了物品：[测试长剑]。',20,380)
  c.fillText('公会支出：2金币3银币5铜币',20,425)
  c.fillText(String(i),800,50);await new Promise(ok=>setTimeout(ok,70))
 }
 rec.stop();await finished
 const dt=new DataTransfer();dt.items.add(new File(data,'sample.webm',{type:'video/webm'}))
 const input=document.querySelector('#movie');input.files=dt.files;input.dispatchEvent(new Event('change'))
})
await p.waitForTimeout(500)
console.log(await p.evaluate(async()=>{const v=document.querySelector('video');v.muted=true;try{await v.play();v.pause()}catch(e){console.log(e)}return [v.readyState,v.videoWidth,v.error?.message,v.duration,document.querySelector('#filename').innerText]}))
await p.waitForFunction(()=>document.querySelector('video').readyState>=2)
await click('markloot');await fill('name','测试戒指');await save()
assert.equal(await p.locator('[data-mark]').count(),1)
await p.setViewportSize({width:1280,height:980})
await click('crop')
await p.screenshot({path:'.test-video.png',fullPage:true})
if(!process.argv.includes('--model'))await p.route('**/api/recognize',route=>route.fulfill({json:{rows:[
{kind:'loot',name:'测试长剑',person:'测试甲',time:'',frame:0,qty:1,boss:'',amount:0,evidence:'测试甲获得了物品：[测试长剑]。'},
{kind:'out',name:'公会支出',time:'',frame:0,qty:1,boss:'',amount:20305,evidence:'公会支出：2金币3银币5铜币'}]}}))
{
 await click('scan')
 await p.waitForFunction(()=>!document.querySelector('[data-a=scan]').disabled,null,{timeout:200000})
 console.log('VISION',await p.locator('#progress').textContent(),await p.locator('#candidates').textContent())
 assert.equal(await p.locator('[data-index]').count(),2)
 await p.locator('[data-index="0"]').click();await save()
 assert.equal(await p.locator('[data-mark]').count(),2)
 await p.locator('[data-index="0"]').click();await save()
 assert.equal(await p.locator('[data-mark]').count(),3)
}
await click('players')
await click('gearImport')
const {sample}=await import('./log.mjs')
await p.locator('#logGear').setInputFiles({name:'WoWCombatLog-test.txt',mimeType:'text/plain',buffer:Buffer.from(sample)})
await p.locator('[data-alias="0"]').fill('测试甲')
await save()
await p.locator('[data-person="测试甲"]').click()
await p.waitForSelector('.changed img')
assert.equal(await p.locator('.slot.changed').count(),1)
assert((await p.locator('.diff').innerText()).includes('死亡召唤者'))
await click('personMoney')
await p.locator('[name=scope]').selectOption('both')
await p.locator('[name=kind]').selectOption('out')
await fill('name','补贴');await fill('amount','2');await save()
assert((await p.locator('.pTotals .green').innerText()).includes('2 G'))
await click('personLoot');await fill('name','17075')
await p.waitForSelector('#whCard .whStats')
await save()
await p.locator('[data-item="17068"]').click()
await p.waitForSelector('dialog .whStats')
await click('close')
await p.setViewportSize({width:390,height:844})
await p.screenshot({path:'.test-profile.png',fullPage:true})
assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth))
await p.setViewportSize({width:1280,height:930})
await p.screenshot({path:'.test-pcprofile.png',fullPage:true})
await click('home')
await p.locator('.lootList button').first().click()
await p.waitForSelector('#whCard .whStats')
await p.screenshot({path:'.test-tooltip.png'})
await click('close')
const {fixture}=await import('./bg-fixture.mjs')
async function openBG(){
 await click('review');await click('bgImport')
 await p.locator('#bgFile').setInputFiles({name:'BGNext.lua',mimeType:'text/plain',buffer:Buffer.from(fixture)})
 await p.waitForSelector('#bgCount')
}
await openBG()
await p.setViewportSize({width:390,height:844})
assert(await p.locator('dialog').evaluate(d=>d.scrollWidth<=d.clientWidth))
assert.equal(await p.locator('[name=owner0]').inputValue(),'测试甲')
assert.equal(await p.locator('[name=take2]').isChecked(),false)
for(const k of ['take0','take1','addRoster'])await p.locator('[name='+k+']').check()
await p.screenshot({path:'.test-bg.png'})
await p.locator('dialog [type=submit]').click()
assert.match(await p.locator('#error').textContent(),/公会收付款/)
await p.locator('[name=cashier]').check()
await save()
await p.setViewportSize({width:1280,height:930})
await openBG()
assert.equal(await p.locator('#bgPreview input[name^=take]:disabled').count(),2)
await click('close')
const state=await (await fetch(url+'/api/book')).json()
assert.equal(state.book.raids.length,1)
assert.equal(state.book.raids[0].rows.filter(e=>e.sourceKey).length,2)
assert(state.book.raids[0].members.includes('测试丙'))
assert.equal(state.book.raids[0].rows.find(r=>r.name==='测试肩甲').qty,2)
assert.equal((await fetch(url+'/api/book',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...state,rev:0})})).status,409)
if(process.argv.includes('--lan')){
 const share=async body=>(await fetch(url+'/api/share',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})).json()
 const address=(await share({action:'info'})).addresses[0]
 try{
  for(const access of ['view','edit','model']){
   const d=await share({action:'start',address,access})
   assert(d.qr?.startsWith('data:image/png'),d.error)
   const [base,key]=d.url.split('#')
   const headers={authorization:'Bearer '+key,'Content-Type':'application/json'}
   assert.equal((await fetch(base+'api/book')).status,401)
   const r=await (await fetch(base+'api/book',{headers})).json()
   assert.equal(r.role,access)
   const save=await fetch(base+'api/book',{method:'POST',headers,body:JSON.stringify(r)})
   assert.equal(save.status,access==='view'?403:200)
   const guard=await fetch(base+'api/recognize',{method:'POST',headers,body:'{}'})
   assert.equal(guard.status,403)
   console.log('LAN',access,'OK')
  }
 }finally{await share({action:'stop'})}
}
console.log('OK',state.rev)
}finally{await browser?.close();test.kill()}
