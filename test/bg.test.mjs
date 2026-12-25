import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseBG,bgRecord} from '../public/bg-data.mjs'
import {validate,stats} from '../public/model.mjs'
import {fixture} from './bg-fixture.mjs'

test('合并拾取与表格，标价、欠款和未完成交易不计入流水',()=>{
 const [b]=parseBG('\ufeff'+fixture)
 assert.deepEqual(b.members,['测试甲','测试乙','测试丙'])
 assert.equal(b.rows.length,3)
 const [drop,paid,refund]=b.rows
 assert.equal(drop.quality,'史诗')
 assert.equal(drop.boss,'寒嚎')
 assert.match(drop.note,/拾取人 测试乙.*标价 1200 G.*欠款 200 G/)
 assert.equal(drop.person,'测试甲')
 assert.equal(paid.review,false)
 assert.equal(refund.review,true)
 const rows=b.rows.map((e,i)=>bgRecord(e,e.person,()=>String(i)))
 validate({guild:'测试',raids:[{id:'a',name:b.name,members:b.members,date:b.date,rows}]})
 assert.deepEqual(stats(rows),{loot:1,pending:0,in:10000000,out:3000000,net:7000000})
 assert.equal(rows[1].scope,'both')
 assert.equal(new Set(rows.map(e=>e.sourceKey)).size,3)
 assert.deepEqual(parseBG(fixture.replace('pending','complete'))[0].rows.map(e=>e.sourceKey),rows.map(e=>e.sourceKey))
})
test('副本或服务器不同，不合并交易，不将拍卖买家直接视为获得者',()=>{
 for(const text of [fixture.replace('="BDforever"','="ONYforever"').replace('BDforever@','ONYforever@'),fixture.replace('["sourceRealm"]="测试服"','["sourceRealm"]="另一个服"')]){
  const b=parseBG(text).find(x=>x.fb==='BDforever')
  assert.equal(b.rows.length,1)
  assert.equal(bgRecord(b.rows[0],'',()=>1).status,'待分配')
 }
 const b=parseBG(fixture.replace('["trades"]','returns={{status="pending",itemId=17075}},["trades"]'))[0]
 assert.equal(b.rows[0].person,undefined)
})
test('不能执行 Lua，拒绝截断、过深和无关文件',()=>{
 for(const s of [fixture+';run()',fixture.slice(0,-5),'BiaoGe='+('{'.repeat(65)),'BiaoGe={}','BiaoGe={evil=doSomething()}'])assert.throws(()=>parseBG(s))
})

