import {test} from 'node:test'
import assert from 'node:assert/strict'
import {indexLog,readPull,stateAt,inferClass} from '../public/replay-log.mjs'
import {spellLines} from '../wowhead.mjs'

test('技能提示保留施法信息与效果，清除网页标签和注释',()=>{
 assert.deepEqual(spellLines('<b>月光</b><br>瞬发<div class="q">造成<!--n-->100点伤害。</div>'),['瞬发','造成100点伤害。'])
 assert.deepEqual(spellLines('<table><tr><td>月光</td></tr></table><table><tr><td>每秒受到伤害<br>持续3秒</td></tr></table>'),['每秒受到伤害','持续3秒'])
})

test('跨日场次、UTF-8 偏移、事件归属及死亡后恢复',async()=>{
 const log=new Blob([
 '12/24/2026 23:58:00.000  ZONE_CHANGE,1,"测试",0\r\n',
 '12/24/2026 23:59:58.000  ENCOUNTER_START,1,"首领,一",242,20,1\r\n',
 '12/24/2026 23:59:58.100  SPELL_CAST_START,Creature-1,"首领,一",0,0,Player-A,"甲-一区",0,0,42,"火焰",4\r\n',
 '12/24/2026 23:59:59.000  SPELL_DAMAGE,Creature-1,"首领,一",0,0,Player-A,"甲-一区",0,0,42,"火焰",4,Player-A,0,0,500,1,2,3,0,0,0,1,2,3,0,-40,100,0,1,63\r\n',
 '12/24/2026 23:59:59.012  UNIT_DIED,0,nil,0,0,Player-A,"甲-一区",0,0,1\r\n',
 '12/25/2026 00:00:01.000  SPELL_CAST_SUCCESS,Player-A,"甲-一区",0,0,0,nil,0,0,123,"回春术",8,Player-A,0,80,500,1,2,3,0,0,0,1,2,3,0,-39,100,0,1,63\r\n',
 '12/25/2026 00:00:04.000  ENCOUNTER_END,1,"首领,一",242,20,1,6000\r\n',
 '12/25/2026 00:00:05.123  ENCOUNTER_START,2,"测试",242,20,1\n',
 '12/25/2026 00:00:05.124  ENCOUNTER_END,2,"测试",242,20,0,1'
 ])
 const {pulls,skipped}=await indexLog(log)
 assert.equal(skipped,1)
 assert.equal(pulls.length,1)
 assert.equal(pulls[0].duration,6000)
 assert.equal(pulls[0].boss,'首领,一')
 const d=await readPull(log,pulls[0]),u=d.players[0]
 assert.equal(d.deaths[0].spell,'火焰')
 assert.equal(d.deaths[0].spellId,42)
 assert.deepEqual(d.events.map(e=>e.spellId),[42,123])
 assert.equal(u.classKey,'druid')
 assert.equal(d.enemies[0].positions.length,0)
 assert.equal(stateAt(u,1012).dead,true)
 assert.equal(stateAt(u,3000).dead,false)
 assert.equal(stateAt(u,3000).p.hp,80)
 assert.equal(stateAt(u,3000).x,-39)
 assert.equal(stateAt(u,8050).x,undefined)
})
test('短间隔插值，不跨越长时间缺失或瞬移',()=>{
 const points=[0,1000,4000,4500].map((t,i)=>({t,x:[2,4,6,60][i],y:0,hp:100}))
 const u={points,positions:points,casts:[],deaths:[]}
 assert.equal(stateAt(u,500).x,3)
 assert.equal(stateAt(u,3000).x,4)
 assert.equal(stateAt(u,4200).x,6)
})
test('职业推断不使用未知技能，证据相同时保留未知',()=>{
 assert.equal(inferClass([{spell:'祝福之水'}]),null)
 assert.equal(inferClass([{spell:'回春术'},{spell:'审判'}]),null)
 assert.equal(inferClass([{spell:'真言术:盾'}]),'priest')
})
test('死亡明细按目标和十秒窗口分开，近战只记落地，忽略死亡后同毫秒的治疗',async()=>{
 const row=(stamp,type,target='A',owner=target)=>'12/24/2026 20:00:'+stamp+'  '+type+',Creature-1,"乙",0,0,Player-'+target+',"甲",0,0,'+
  (type.startsWith('SWING')?'':'12,"测试",1,')+'Player-'+owner+',0,100,500,1,2,3,0,0,0,1,2,3,0,-40,100,0,1,63,150,170,20,0,nil'
 const file=new Blob([[
  '12/24/2026 20:00:00.000  ENCOUNTER_START,1,"测试",242,20,1',
  row('01.999','SPELL_DAMAGE'),row('02.000','SPELL_PERIODIC_HEAL'),
  row('03.000','SPELL_DAMAGE','B'),row('08.000','SWING_DAMAGE'),
  row('08.002','SWING_DAMAGE_LANDED'),row('12.000','SPELL_DAMAGE'),
  '12/24/2026 20:00:12.000  UNIT_DIED,0,nil,0,0,Player-A,"甲",0,0,1',
  row('12.000','SPELL_HEAL'),
  '12/24/2026 20:00:13.000  ENCOUNTER_END,1,"测试",242,20,0,13000'
 ].join('\n')])
 const {pulls}=await indexLog(file)
 const {deaths}=await readPull(file,pulls[0])
 const log=deaths[0].recent
 assert.deepEqual(log.map(e=>e.t),[2000,8002,12000])
 assert.equal(log[0].heal,true)
 assert.equal(log[0].amount-log[0].excess,130)
 assert.equal(log[1].spell,'近战攻击')
})
