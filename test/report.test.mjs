import {test} from 'node:test'
import assert from 'node:assert/strict'
import {selectBook,renderReport} from '../report.mjs'
const base={time:'21:10:00',person:'玩家一',note:'SECRET备注',file:'SECRET.mp4',sourceKey:'SECRET原始数据',at:0}
const book={guild:'星火<测试>',raids:[
 {id:'day1',name:'旧活动',date:'2026-12-01',members:['玩家一','玩家二'],rows:[]},
 {id:'day2',name:'本次活动',date:'2026-12-02',members:['玩家一','空记录'],rows:[
  {...base,id:'a',kind:'in',scope:'both',amount:100000,name:'交易款'},
  {...base,id:'b',kind:'in',scope:'personal',amount:75000,name:'个人入账'},
  {...base,id:'c',kind:'loot',quality:'精良',boss:'首领',qty:2,status:'已分配',name:'测试<script>坏</script>'}
 ]}
]}
test('战报按选定活动导出，保留个人收支方向，不带原始来源或可执行脚本',async()=>{
 const single=selectBook(book,{raid:'day2',money:true})
 const {html}=await renderReport(single,{money:true})
 assert.match(html,/本次活动/)
 assert.match(html,/-2\.5 G/)
 assert.match(html,/空记录/)
 assert.match(html,/&lt;script&gt;/)
 assert.doesNotMatch(html,/SECRET|旧活动|<script|https?:\/\/127|\/api\//)
 assert.equal(book.raids[1].rows.length,3)
})
test('隐藏金币会移除交易，汇总包含各活动与参团次数',async()=>{
 const {html}=await renderReport(selectBook(book,{raid:null,money:false}))
 assert.doesNotMatch(html,/交易款|个人入账|公会结余|个人净收入|SECRET/)
 assert.match(html,/旧活动/)
 assert.match(html,/2 场 · 2 件/)
 assert.throws(()=>selectBook(book,{raid:'invalid'}))
})
test('正式账簿不采用请求中的演示数据',()=>{
 const chosen=selectBook(book,{demo:{guild:'其他公会',raids:[]},raid:'day1'})
 assert.equal(chosen.guild,book.guild)
 assert.equal(chosen.demo,false)
})

