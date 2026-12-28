import {chromium} from 'playwright-core'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync} from 'node:fs'
import assert from 'node:assert/strict'
import {sample} from './log.mjs'
import {stats} from '../public/model.mjs'

const dir=mkdtempSync('.test-auction-')
const server=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'49341',BOOK_DIR:dir},stdio:['ignore','pipe','inherit']})
const url='http://127.0.0.1:49341'
let browser
try{
 await once(server.stdout,'data')
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true})
 const p=await browser.newPage({viewport:{width:1320,height:840}})
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 p.setDefaultTimeout(20000)
 const click=a=>p.locator('[data-a="'+a+'"]:visible').first().click()
 const save=async()=>{
  await p.locator('dialog [type=submit]').click()
  try{await p.locator('dialog').waitFor({state:'hidden',timeout:90000})}
  catch(e){console.log(await p.locator('#error').textContent(),errors);throw e}
 }
 const getRaid=async()=>(await (await fetch(url+'/api/book')).json()).book.raids[0]
 const file=(name,data)=>({name,mimeType:'text/plain',buffer:Buffer.from(data)})
 const chat=file('WoWChatLog.txt',['1: 戒指 (68)','2: 项链 (68)','拍卖成功 戒指 测试甲 一区 120','拍卖成功 项链 测试甲 一区 150','——通报账单——','流拍：项链','分钱人数：1人','人均工资：100'].map(msg=>'12/24 21:35:58.123  [团队领袖] 团长： '+msg).join('\n'))
 await p.goto(url)
 await click('raidImport')
 await p.locator('#raidFiles').setInputFiles([file('WoWCombatLog.txt',sample),chat])
 await p.waitForSelector('.settleTotal')
 assert.match(await p.locator('.settleTotal').innerText(),/应收 120 G .*待确认 2 项/)
 await save()
 assert.equal((await getRaid()).rows.length,3)
 await p.reload()
 await click('settle')
 await p.locator('.checkDeal').filter({hasText:'项链'}).locator('.decision').selectOption('1')
 await p.locator('.checkDeal').filter({hasText:'团队工资'}).locator('.decision').selectOption('0')
 assert.match(await p.locator('.settleTotal').innerText(),/应付 100 G .*待确认 0 项/)
 await save()
 const raid=await getRaid()
 assert.equal(raid.rows.length,4)
 assert.equal(stats(raid.rows).net,200000)
 await click('loot')
 await click('raidImport')
 await p.locator('#raidFiles').setInputFiles(chat)
 await p.waitForSelector('#raidPreview')
 assert(await p.locator('dialog [type=submit]').isDisabled())
 assert.deepEqual(errors,[])
 console.log('联合导入、保存待确认、刷新后核账、重复补录通过')
}finally{await browser?.close();server.kill()}
