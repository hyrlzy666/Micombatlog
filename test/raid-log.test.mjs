import test from 'node:test'
import assert from 'node:assert/strict'
import {lootFromChat,mergeRaid,pack,unpack} from '../public/raid-log.mjs'
import {indexLog,readPull} from '../public/replay-log.mjs'
import {readFights} from '../public/gear.mjs'
import {validate} from '../public/model.mjs'
import {sample} from './log.mjs'

const file=new Blob([sample])
const {pulls}=await indexLog(file)
const chat=[
 '12/24 21:20:58.123  团长获得了物品：灭团记录。',
 '12/24 21:35:56.123  |Hchannel:RAID|h[团队领袖]|h 玩家： 3: 装备 (72)',
 '12/24 21:35:56.123  |Hchannel:RAID|h[团队领袖]|h 玩家： 4: 装备 (72)',
 '12/24 21:35:56.127  |Hchannel:RAID|h[团队领袖]|h 玩家： 4: 装备 (72)',
 '12/24 21:35:57.143  团长获得了物品：装备。',
 '12/24 21:35:57.153  你获得了物品：材料x3。',
 '12/24 21:40:20.500  团长获得了物品：装备。',
 '12/24 21:40:21.987  [团队领袖] 玩家： 1: 小怪装备 (65)',
 '12/24 21:50:56.555  团长获得了物品：无关。'
].join('\n')

test('只关联击杀，清单和延迟拾取去重，保留同名不同编号',()=>{
 assert.equal(pulls.length,2)
 const loot=lootFromChat(chat,pulls)
 assert.equal(loot.length,4)
 const [a,b,c,d]=loot
 assert.notEqual(a.sourceKey,b.sourceKey)
 for(const row of [a,b]){
  assert.equal(row.name,'装备')
  assert.equal(row.boss,'奥妮克希亚')
  assert.equal(row.status,'待分配')
  assert.equal(row.person,'')
  assert.match(row.note,/拾取人 团长/)
 }
 assert.equal(c.listed,false)
 assert.equal(c.qty,3)
 assert.equal(d.boss,'')
 assert.deepEqual(lootFromChat('',pulls),[])
})

test('重复导入不覆盖已分配记录，日志可分开导入，装备和跑分共用成员名',async()=>{
 const r={id:'test',name:'测试',date:'2026-12-24',members:['测试甲'],rows:[]}
 const gear=await readFights(file)
 const records=pulls.map(p=>({...p,key:'a'.repeat(64),players:[{person:'测试甲-一区',actual:5}]}))
 const alias=new Map([['测试甲-一区','测试甲']])
 let i=0
 const uid=()=>String(++i)
 mergeRaid(r,gear,records,[],uid,alias)
 const rows=lootFromChat(chat,r.pulls).filter(e=>e.listed)
 mergeRaid(r,null,[],rows,uid)
 Object.assign(r.rows[0],{status:'已分配',person:'测试甲'})
 mergeRaid(r,gear,records,rows,uid,alias)
 validate({guild:'测试',raids:[r]})
 assert.equal(r.rows.length,3)
 assert.equal(r.rows[0].status,'已分配')
 assert.equal(r.pulls.length,2)
 assert.equal(r.fights.length,2)
 assert.equal(r.members.length,1)
 assert.equal(r.pulls[1].players[0].person,r.fights[1].people[0].person)
})

test('回放存储移除 GUID，重建施法索引，近战只统计一次并扣掉过量',async()=>{
 const prefix='12/24/2026 21:20:01.123+8  '
 const common=',Player-111-ABC,"角色",0,0,Creature-123,"首领",0,0,'
 const blob=new Blob([['SPELL_CAST_START,Creature-123,"首领",0,0,Player-111-ABC,"角色",0,0,2,"冲锋",1','SWING_DAMAGE'+common+'100,100,0','SWING_DAMAGE_LANDED'+common+'100,100,0',
 'SPELL_CAST_SUCCESS'+common+'45,"打击",1','SPELL_DAMAGE'+common+'45,"打击",1,80,80,5'].map(s=>prefix+s).join('\n')])
 const data=await readPull(blob,{...pulls[0],offset:0,end:blob.size})
 assert.equal(data.players[0].damage,175)
 const json=JSON.stringify(pack(data))
 assert.doesNotMatch(json,/Player-111|Creature-123/)
 const saved=unpack(JSON.parse(json))
 assert.equal(saved.players[0].casts[0].spell,'打击')
 assert.equal(saved.players[0].casts[0].target,saved.enemies[0].id)
})
