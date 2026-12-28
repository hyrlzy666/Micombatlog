// Run against the local server. Intercept all API calls to keep the real ledger untouched.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'

const url='http://127.0.0.1:49327/'
const book={guild:'测试公会',raids:[
 {id:'old',date:'2026-09-15',name:'深穴',members:['月光'],rows:[]},
 {id:'new',date:'2026-12-01',name:'奥妮克希亚的巢穴',members:['星落','铁壁'],rows:[
  {id:'l',kind:'loot',name:'测试装备',status:'待分配',qty:2,quality:'史诗'},
  {id:'a',kind:'in',amount:10000,scope:'personal',time:'12:00',name:'个人收入'},
  {id:'b',kind:'out',amount:20123,scope:'both',time:'13:00',name:'补贴',person:'铁壁'}
 ]}
]}
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true})
try{
 const page=await browser.newPage()
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.setDefaultTimeout(5000)
 let role='host'
 await page.route('**/api/**',route=>route.fulfill({json:route.request().url()===url+'api/book'?{role,book,rev:1}:[]}))
 await page.goto(url)
 await page.click('nav [data-a=history]')
 const rows=page.locator('button.raidLine')
 assert.match(await rows.first().innerText(),/奥妮克希亚/)
 assert.match(await rows.first().innerText(),/2 件待分配/)
 assert.deepEqual(await page.locator('.metric strong').allTextContents(),['2件','0G','2.0123G','-2.0123G'])
 for(const width of [1440,1201,1100,1024,861,768,721,390,320]){
  await page.setViewportSize({width,height:844})
  assert.equal(await page.locator('nav button').first().getAttribute('aria-label'),'活动记录')
  assert.equal(await page.locator('nav button').first().innerText(),width<=480?'活动':'活动记录')
  assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth&&Array.from(document.querySelectorAll('nav button,.raidLine')).every(b=>b.scrollWidth<=b.clientWidth+1)),'overflow '+width)
 }
 await page.fill('#raidSearch','月光')
 assert.equal(await rows.count(),1)
 assert.equal(await page.locator('.metric strong').last().textContent(),'0G')
 await page.selectOption('#raidMonth','2026-12')
 assert.equal(await rows.count(),0)
 await page.click('.empty [data-a=history]')
 await page.selectOption('#raidMonth','2026-12')
 assert.equal(await rows.count(),1)
 await rows.first().click()
 assert.equal(await page.textContent('h1 button'),'奥妮克希亚的巢穴')
 await page.goBack()
 await page.click('[data-a="pick/all"]')
 assert.equal(await page.textContent('h1 button'),'全部活动')
 role='view'
 await page.goto(url+'?page=history')
 await rows.first().waitFor()
 assert.equal(await page.locator('#summary [data-a=new]').count(),0)
 assert.deepEqual(errors,[])
 console.log('活动记录页面检查通过')
}finally{await browser.close()}
