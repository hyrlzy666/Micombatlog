import test from 'node:test'
import assert from 'node:assert/strict'
import {gold,copper,stats,validate,clock} from '../public/model.mjs'
test('金币换算及精度',()=>{
 for(const v of ['0.0001','1','10000.0123','0.03','100.1'])assert.equal(gold(copper(v),false),v)
 for(const v of ['0','-2','1.00001','N/A','10G'])assert.throws(()=>copper(v))
 assert.equal(gold(copper('2.0305')), '2.0305')
 assert.equal(gold(-10000001),'-1,000.0001')
})
test('装备数量和金币独立统计',()=>{
 const rows=[{kind:'loot',qty:3,status:'待分配'},{kind:'loot',qty:1,status:'已分配'},{kind:'in',amount:10},{kind:'out',amount:20}]
 assert.deepEqual(stats(rows),{loot:4,in:10,out:20,net:-10,pending:3})
})
test('拒绝重复ID、金额异常和缺失获得者',()=>{
 const row={id:'row',kind:'in',name:'拨款',amount:100,at:0,file:'',note:'',person:'',time:'20:00:00'}
 const book={guild:'公会',raids:[{id:'raid',name:'深穴',date:'2026-12-24',members:[],rows:[row]}]}
 validate(book)
 for(const v of [{id:'raid'},{amount:0},{amount:0.5},{kind:'loot',quality:'史诗',status:'已分配',boss:'',qty:1}]){
  const bad=structuredClone(book)
  Object.assign(bad.raids[0].rows[0],v)
  assert.throws(()=>validate(bad))
 }
})
test('录像时间',()=>assert.equal(clock(3762.9),'01:02:42'))
