import {test} from 'node:test'
import assert from 'node:assert/strict'
import {attempt,benchmark,deathWave,fightReport} from '../public/replay-report.mjs'
import {buildAnalysis} from '../public/replay-analysis.mjs'

const pull={duration:20000,result:'未击杀'}
const unit={name:'甲-一区',id:'a',label:'甲',output:[
 [100,0,60,0,'火球',false,null,'b',1],
 [300,0,40,0,'挥击',false,'小鬼','b',2],
 [600,1,60,40,'治疗',false,null,'a',3],
 [700,1,20,0,'盾',true,null,'a',4]
]}
const base={players:[unit],enemies:[{id:'b',points:[{hp:90,max:100},{hp:12,max:100},{hp:100,max:100}]}],
 focus:['b'],includesAbsorbs:true,includesPets:true,events:[],deaths:[],
 analysis:{taken:[[3000,'b','a',1,'受击',150,30]],controls:[
  [1,'pet','b',6,'打断技能','打断',2,'火球','a'],
  [2,'a','a',7,'净化','失败',5,'毒'],
  [3,'a','a',7,'净化','驱散',5,'毒']
 ]}}
const report=d=>fightReport(d,pull,buildAnalysis(d,pull.duration))
test('全场个人统计直接使用有效量，宠物、护盾、过量与控制事件各计一次',()=>{
 const r=report(base),p=r.persons[0]
 assert.deepEqual([p.dps,p.hps,p.taken,p.pet,p.absorb,p.over],[5,4,120,40,20,40])
 assert.deepEqual([p.interrupts,p.dispels,p.controls.length],[1,1,2])
 assert.equal(r.summary.low,.12)
 assert.equal(r.wave,null)
 assert.equal(r.summary.first,undefined)
 assert.equal(attempt({...base,focus:['b','c']},pull).low,null)
})
test('集中减员按不同角色去重，包含第五秒边界，相同人数取最早一波',()=>{
 const d=(t,id)=>({t,id,hit:{spellId:7,spell:'爆炸'}})
 assert.equal(deathWave([d(0,'a'),d(300,'a')]),null)
 const wave=deathWave([d(0,'a'),d(300,'a'),d(5000,'b'),d(12000,'c'),d(12001,'d')])
 assert.deepEqual(wave,{start:0,end:5000,size:2,shared:{spell:'爆炸',count:2}})
})
test('最后受击只看三秒，回顾只统计十秒内的伤害、有效治疗和吸收',()=>{
 const r=report({...base,deaths:[{id:'a',t:11000,recent:[
  {t:999,amount:40},{t:1000,amount:30,excess:5},
  {t:7999,amount:80,spell:'旧伤'},{t:8000,heal:true,amount:50,excess:20},
  {t:9000,heal:true,absorb:true,amount:15},{t:11001,amount:50}
 ]}]})
 const d=r.deaths[0]
 assert.equal(d.hit,undefined)
 assert.deepEqual([d.recent.length,d.incoming,d.received,d.shields],[4,105,45,15])
 assert.deepEqual([r.start,r.end,r.summary.dead],[1000,16000,1])
})
test('战斗结束时裁剪事件窗口，关联小鬼并合并首领挥砍的次级命中',()=>{
 const cast=(t,id,spellId)=>({t,id,action:'施放',spellId,spell:'技能'})
 const r=report({...base,events:[cast(18500,'b',1295903),cast(18501,'b',1295687),cast(18800,'imp',1296425)],
  deaths:[{t:19000,id:'a',recent:[{t:16000,spell:'火焰',amount:20}]}]})
 assert.equal(r.end,pull.duration)
 assert.equal(r.timeline.length,3)
 assert.equal(r.timeline.at(-1).spell,'火焰')
})
test('跨场按完整角色名匹配，排除同名跨服、缺少统计的场次',()=>{
 const s=(name,dps,hps)=>({players:[{id:'任意',name,dps,hps}]})
 const p={name:'甲-一区',dps:20,hps:8}
 assert.deepEqual(benchmark([s(p.name,10,9),s(p.name,20,5),s(p.name,null,null),s('甲-二区',100,100)],p),{count:2,dps:15,hps:7})
 assert.equal(benchmark([],p),null)
})
test('旧回放或无玩家时保留未知状态，不将缺少数据当作实际零值',()=>{
 const old={...base,analysis:undefined,players:[{name:'甲',id:'a'}]}
 const p=report(old).persons[0]
 assert.deepEqual([p.dps,p.hps,p.taken],[null,null,null])
 assert.equal(report({...old,players:[]}).persons.length,0)
})

test('机制点名只关联同一目标、技能和移除时刻的成功驱散',()=>{
 const d={...base,analysis:{...base.analysis,
  auras:[[100,'b','a',1295704,'末日印记',1,'+'],[1000,'b','a',1295704,'末日印记',1,'-']],
  controls:[[550,'b','a',1,'驱散','驱散',1295704,'末日印记'],
    [1000,'b','a',1,'驱散','失败',1295704,'末日印记'],
    [1000,'a','a',1,'驱散','驱散',1295704,'末日印记']]}}
 const p=report(d).persons[0]
 assert.equal(p.bossDamage,100)
 assert.equal(p.assigned.length,1)
 assert.equal(p.assigned[0].dispel,'甲')
})
