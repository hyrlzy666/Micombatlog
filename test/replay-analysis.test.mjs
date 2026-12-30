import test from 'node:test'
import assert from 'node:assert/strict'
import {indexLog,readPull} from '../public/replay-log.mjs'
import {pack,unpack} from '../public/raid-log.mjs'
import {activeAura,auraRows,buildAnalysis,buildAuras,overlaps,segments,totals} from '../public/replay-analysis.mjs'

const a='Player-111-A,"甲",0,0,',b='Player-222-B,"乙",0,0,',mob='Creature-3,"首领",0,0,',pet='Pet-5,"狼",0,0,'
async function parse(lines){
 const s=['00.000  ENCOUNTER_START,123,"首领",1,20',...lines,'10.000  ENCOUNTER_END,123,"首领",1,20,1']
 const file=new Blob([s.map(l=>'12/26/2026 19:00:'+l).join('\n')])
 const [p]=(await indexLog(file)).pulls
 const raw=await readPull(file,p)
 const text=JSON.stringify(pack(raw))
 assert.doesNotMatch(text,/(Player|Creature|Pet)-\d/)
 const data=unpack(JSON.parse(text))
 return buildAnalysis(data,p.duration)
}
test('全程承伤只记落地一次，按伤害和治疗目标统计宠物、护盾和过量',async()=>{
 const m=await parse([
  '00.100  SPELL_SUMMON,'+a+pet+'1,"召唤",1',
  '00.200  SPELL_CAST_SUCCESS,'+mob+a+'11,"伤害",1',
  '01.000  SWING_DAMAGE,'+mob+a+'100,100,0',
  '01.001  SWING_DAMAGE_LANDED,'+mob+a+'100,100,0',
  '01.200  SPELL_DAMAGE,'+mob+b+'11,"伤害",1,600,600,80',
  '02.000  SPELL_PERIODIC_HEAL,'+a+b+'42,"回春",1,100,100,35',
  '02.200  SPELL_ABSORBED,'+mob+b+a+'43,"盾",2,50,100,nil',
  '02.300  SPELL_DAMAGE,'+pet+mob+'44,"撕咬",1,135,135,5',
  '05.000  SPELL_DAMAGE,'+a+mob+'45,"射击",1,50,50,0'
 ])
 assert.deepEqual(m.taken.map(e=>e.amount),[100,520])
 assert.deepEqual(m.taken.map(e=>m.label(e.target)),['甲','乙'])
 const [out]=totals(m.damage,e=>e.target)
 assert.equal(m.label(out.key),'首领')
 assert.equal(out.pet,130);assert.equal(out.amount,180)
 const [h]=totals(m.healing,e=>e.target)
 assert.equal(m.label(h.key),'乙')
 assert.deepEqual([h.amount,h.absorb,h.over],[115,50,35])
 assert.equal(m.damage.filter(e=>overlaps(e,0,5000,10000)).length,1)
 assert.equal(m.damage.filter(e=>overlaps(e,0,5000,10000,true)).length,2)
})
test('打断、驱散、偷取和失败有独立记录，匹配读条及减益的响应时间',async()=>{
 const m=await parse([
  '00.500  SPELL_CAST_START,'+mob+b+'22,"读条",4',
  '00.600  SPELL_AURA_APPLIED,'+mob+b+'12,"诅咒",4,DEBUFF',
  '01.010  SPELL_INTERRUPT,'+a+mob+'33,"脚踢",1,22,"读条",4',
  '01.500  SPELL_DISPEL_FAILED,'+a+b+'44,"净化",2,12,"诅咒",4',
  '02.100  SPELL_AURA_REMOVED,'+mob+b+'12,"诅咒",4,DEBUFF',
  '02.100  SPELL_DISPEL,'+a+b+'44,"净化",2,12,"诅咒",4,DEBUFF',
  '02.200  SPELL_STOLEN,'+a+mob+'55,"偷取",2,16,"加速",4,BUFF',
  '03.000  SPELL_CAST_START,'+mob+b+'22,"读条",4',
  '04.000  SPELL_CAST_SUCCESS,'+mob+b+'22,"读条",4',
  '05.000  SPELL_CAST_START,'+a+mob+'88,"输出",1'
 ])
 assert.equal(m.interrupts[0].delay,510)
 assert.equal(m.interrupts[0].extra,'读条')
 assert.deepEqual(m.dispels.map(e=>e.action),['失败','驱散','偷取'])
 assert.deepEqual(m.dispels.map(e=>e.delay),[undefined,1500,undefined])
 assert.deepEqual(m.bossCasts.map(e=>e.status),['已打断','施放成功'])
 assert.equal(m.playerCasts[0].status,'仅读条')
 assert.deepEqual(segments({},m,'22',10000),[[0,500],[500,3000],[3000,10000]])
})
test('覆盖率合并多来源，刷新不重复计时，层数、初始光环和未结束标记可回放',()=>{
 const row=(t,source,op,n=null)=>[t,source,'A',9,'增益',0,op,n]
 const ws=buildAuras({players:[{id:'A',preparation:{auras:[9]}}],analysis:{auras:[
  row(1000,'A','~'),row(2000,'A','↑',3),row(3000,'B','+'),row(4000,'A','↓',2),
  row(6000,'A','-'),row(8000,'B','-'),row(9000,'B','+')
 ]}},10000)
 assert.equal(ws.length,3)
 assert.deepEqual(activeAura(ws[0],3000),{stacks:3,remaining:3000})
 assert.equal(activeAura(ws[0],6000),null)
 assert.equal(activeAura(ws[2],9200).remaining,null)
 const [all]=auraRows(ws,0,10000,10000)
 assert.deepEqual([all.uptime,all.time,all.peak,all.count,all.refresh],[.9,9000,3,2,1])
 assert.equal(auraRows(ws,3500,8500,10000)[0].time,4500)
 assert.equal(auraRows(ws,0,1500,10000,true)[0].peak,1)
})
test('旧存档保留施法记录和按血量分段能力，无明细时不伪造事件',()=>{
 const data={players:[],enemies:[{id:'b',points:[{t:0,hp:100,max:100},{t:2000,hp:74,max:100},{t:5000,hp:24,max:100}]}],events:[{id:'b',spell:'喷吐',t:500,action:'施放'}],focus:['b']}
 const m=buildAnalysis(data,8000)
 assert.equal(m.bossCasts.length,1)
 assert.deepEqual(m.taken,[])
 assert.deepEqual(segments(data,m,'hp',8000),[[0,2000],[2000,5000],[5000,8000]])
})
