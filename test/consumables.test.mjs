import test from 'node:test'
import assert from 'node:assert/strict'
import {indexLog,readPull,readPreparation} from '../public/replay-log.mjs'
import {checkConsumables} from '../public/replay-stats.mjs'
import {pack,unpack} from '../public/raid-log.mjs'

function snapshot(guid,ids,main='1900,2627,0'){
 const gear=Array(19).fill('(0,0,(),(),())')
 gear[15]='(123,60,('+main+'),(),())'
 const auras=ids.map(id=>'Player-9,'+id+',1')
 return 'COMBATANT_INFO,'+guid+','+'0,'.repeat(24)+'[(104773,129433,3)],(0,0,0,0),['+gear+'],['+auras+'],1,0,0,0'
}
test('开战快照按增益目标统计并去重，永久附魔和吃饭动作不算消耗品增益',()=>{
 const prep=readPreparation(snapshot('Player-1',[17538,17538,1248399,21564,25898],'2627,0,0'))
 assert.deepEqual(prep.hands,[0,null])
 const {cells,actual}=checkConsumables({preparation:prep})
 assert.deepEqual(cells[0],[false,false,true,false,false,false])
 assert.deepEqual(cells[1],[true,false,false,false,true,false,false])
 assert.deepEqual(actual[2],['猫鼬'])
 assert(!JSON.stringify(prep).includes('Player-'))
})
test('区分同类消耗品与预设要求，缺少快照或增益字段损坏标为未知',()=>{
 const auras=[17628,1249520,1250972,7844,17539,1250941,1250948,1250931]
 const prep=readPreparation(snapshot('Player-1',auras))
 assert.equal(checkConsumables({preparation:prep}).cells[0][5],true)
 const other=readPreparation(snapshot('Player-1',[17626,...auras.slice(1)]))
 assert.deepEqual(checkConsumables({preparation:other}).cells[0],[true,true,true,true,false,false])
 assert.equal(readPreparation(snapshot('Player-1',[1]).replace('Player-9,1,1','Player-9,1')),undefined)
 assert(checkConsumables({}).cells.slice(0,2).flat().every(v=>v===null))
})
test('保存回放后保留无施法者的快照，施放成功按本人和场次统计',async()=>{
 const file=new Blob([[
  '00.000  ENCOUNTER_START,1,"测试",1,2',
  '00.000  '+snapshot('Player-1',[]),
  '00.000  '+snapshot('Player-2',[1248420,17538]),
  '00.000  '+snapshot('Player-3',[17626]),
  '00.500  SPELL_CAST_START,Player-1,"甲",0,0,Player-2,"乙",0,0,11732,"特效治疗石",1',
  '01.000  SPELL_CAST_SUCCESS,Player-1,"甲",0,0,0,nil,0,0,17531,"恢复法力",1',
  '02.000  SPELL_CAST_SUCCESS,Player-1,"甲",0,0,0,nil,0,0,17538,"猫鼬药剂",1',
  '03.000  ENCOUNTER_END,1,"测试",1,2,0',
  '04.000  SPELL_CAST_SUCCESS,Player-1,"甲",0,0,0,nil,0,0,11732,"特效治疗石",1'
 ].map(l=>'12/25/2026 19:00:'+l).join('\n')])
 const {pulls}=await indexLog(file)
 const parsed=await readPull(file,pulls[0])
 const {players}=unpack(JSON.parse(JSON.stringify(pack(parsed))))
 const [a,b]=players.map(checkConsumables)
 assert.deepEqual(a.cells[2],[false,true,false,false,false,false,true])
 assert.equal(a.uses[1][0].t,1000)
 assert.equal(a.cells[0][2],false)
 assert.equal(b.cells[0][1],true)
 assert(b.cells[2].every(v=>!v))
 const short=await readPull(file,pulls[0],[{guid:'Player-3',name:'丙'}])
 assert.equal(short.players.length,3)
 assert.equal(short.players[2].name,'丙')
 assert.equal(checkConsumables(short.players[2]).cells[0][0],true)
})
