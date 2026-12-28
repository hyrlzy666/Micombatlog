import {chromium} from 'playwright-core'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdirSync,readFileSync,mkdtempSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const dir=mkdtempSync('.test-share-')
const server=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'49331',BOOK_DIR:dir},stdio:['ignore','pipe','inherit']})
const predict=process.argv.includes('--predict')
const out=predict?'.test-results/predict':'.test-results/share'
mkdirSync(out,{recursive:true})
let browser
try{
 await once(server.stdout,'data')
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true})
 const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
 p.on('pageerror',e=>console.error(e))
 p.on('console',m=>{if(m.type()==='error')console.log(m.text())})
 p.setDefaultTimeout(45000)
 await p.goto('http://127.0.0.1:49331')
 await p.waitForSelector('[data-a=report]')
 await p.screenshot({path:out+'/home.png'})
 if(predict){
  const profiles=JSON.parse(readFileSync('tools/forever/profiles.json'))
  const people=['凛冬','晚风听雨']
  const entries=people.map((name,i)=>({id:i+1,name,total:[192000,182400][i]}))
  const data=entries.map(({id})=>({sourceID:id,gear:profiles.fury.raid.parties[0].players[0].equipment.items.map((d,i)=>({slot:[0,1,2,14,4,8,9,5,6,7,10,11,12,13,15,16,17][i],id:i===14?17943:d.id,permanentEnchant:i===14?0:d.enchant}))}))
  await p.click('nav [data-a=wcl]')
  await p.click('button[data-a=predict]:visible')
  await p.click('#predWcl summary')
  await p.fill('#pasteDps',JSON.stringify({fights:[{id:8,kill:true,name:'奥妮克希亚',startTime:0,endTime:192000}],table:{data:{entries:[...entries,{name:'演示其余成员',total:1920000,id:3}]}},events:{data}}))
  await p.click('#parseFight')
  for(let i=0;i<2;i++){
   await p.fill('#player',people[i])
   await p.selectOption('#spec','fury')
   assert.equal(await p.inputValue('#baseline'),'wcl')
   await p.fill('#upgradeIds',[17075,17068][i]+'@15')
   await p.click('#simulate')
   await p.waitForSelector('#predPreview .predLine:nth-of-type('+(i+2)+'),#error:visible',{timeout:35000})
   if(await p.isVisible('#error'))throw Error(await p.textContent('#error'))
  }
  console.log(await p.innerText('#predPreview'))
  assert.equal(await p.locator('#predPreview .predLine').count(),2)
  assert(await p.locator('dialog').evaluate(d=>d.scrollWidth<=d.clientWidth))
  await p.screenshot({path:out+'/predict.png'})
  await p.click('dialog [type=submit]')
  await p.waitForSelector('.forecastPanel details')
  await p.click('.forecastPanel details summary')
  await p.click('button[data-a=home]:visible')
 }
 await p.click('[data-a=report]')
 await p.screenshot({path:out+'/settings.png'})
 for(const ext of ['pdf','html']){
  await p.check('[name=format][value='+ext+']')
  await p.click('dialog [type=submit]')
  await p.waitForSelector('#reportReady a[download],#error:visible')
  if(await p.isVisible('#error'))throw Error(await p.textContent('#error'))
  const action=p.waitForEvent('download')
  await p.click('#reportReady a[download]')
  const file=await action
  assert(file.suggestedFilename().endsWith('.'+ext))
  const path=out+'/demo.'+ext
  await file.saveAs(path)
  console.log(ext,readFileSync(path).length)
  await p.screenshot({path:out+'/ready.png'})
  if(ext==='pdf'){
   assert.equal(readFileSync(path).subarray(0,4).toString(),'%PDF')
   continue
  }
  const tab=await browser.newPage({offline:true,viewport:{width:390,height:844},hasTouch:true,javaScriptEnabled:false})
  const unexpected=[]
  tab.on('request',req=>{if(!req.url().startsWith('file:'))unexpected.push(req.url())})
  await tab.goto(pathToFileURL(path).href)
  assert.equal(await tab.locator('.person').count(),5)
  assert.match(await tab.locator('.it17075').first().evaluate(e=>getComputedStyle(e).backgroundImage),/data:image\/jpeg;base64/)
  assert.match(await tab.locator('.metrics').textContent(),/750/)
  assert.match(await tab.locator('header').textContent(),/1 次击杀/)
  await tab.screenshot({path:out+'/mobile.png'})
  if(predict){
   assert.equal(await tab.locator('.predLine').count(),2)
   assert.match(await tab.innerText('.predLead'),/提升最大/)
   await tab.tap('nav a[href="#predict"]')
   await tab.screenshot({path:out+'/offline.png'})
  }
  await tab.tap('.drop:first-of-type summary')
  await tab.waitForSelector('.stats[open] .attributes')
  assert.match(await tab.locator('.stats[open] .attributes').innerText(),/耐久/)
  await tab.screenshot({path:out+'/item.png'})
  await tab.tap('nav a[href="#players"]')
  await tab.locator('details.person').filter({hasText:'凛冬'}).locator('summary').first().tap()
  const member=tab.locator('.person[open]')
  assert.match(await member.innerText(),/-135 G/)
  assert.match(await member.innerText(),/主手/)
  await tab.screenshot({path:out+'/players.png'})
  for(const width of [320,390,768,1280]){
   await tab.setViewportSize({width,height:890})
   assert(await tab.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'width '+width)
  }
  await tab.goto(pathToFileURL(path).href+'#top')
  await tab.screenshot({path:out+'/desktop.png'})
  assert.deepEqual(unexpected,[])
  console.log('OFFLINE OK')
 }
}finally{await browser?.close();server.kill()}
