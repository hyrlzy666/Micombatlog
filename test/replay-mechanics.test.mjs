import {test} from 'node:test'
import assert from 'node:assert/strict'
import {indexLog,readPull} from '../public/replay-log.mjs'
import {pack,unpack} from '../public/raid-log.mjs'
import {buildAnalysis} from '../public/replay-analysis.mjs'
import {buildMechanics,frameAt,areaFor} from '../public/replay-mechanics.mjs'

const model=(casts,debuffs=[])=>({casts,debuffs,bosses:new Set(['b','c']),players:new Set(['a','d'])})
const swing={t:100,source:'b',target:'a',spell:'狱火挥砍',spellId:1295903,end:1600}
const mark={t:2000,source:'b',target:'a',spell:'末日印记',spellId:1295704,end:6000,removed:true}

test('只保留高级日志中敌人自己的施放朝向，打包后零弧度仍然有效',async()=>{
 const log=new Blob([[
  '12/24/2026 23:59:50.000  ENCOUNTER_START,1,"首领",242,20,1',
  '12/24/2026 23:59:50.100  SPELL_CAST_START,Creature-1,"首领",0,0,0,nil,0,0,1295903,"狱火挥砍",4',
  ...['Creature-1','Player-A','Creature-1'].map((owner,i)=>
   '12/24/2026 23:59:5'+(1+i)+'.600  SPELL_CAST_SUCCESS,Creature-1,"首领",0,0,Player-A,"甲",0,0,1295903,"狱火挥砍",4,'+owner+',0,350,500,1,2,3,0,0,0,1,2,3,0,-39,100,0,'+[0,1,9][i]+',63'),
  '12/24/2026 23:59:56.000  ENCOUNTER_END,1,"首领",242,20,1,6000'
 ].join('\n')])
 const [pull]=(await indexLog(log)).pulls
 const data=unpack(JSON.parse(JSON.stringify(pack(await readPull(log,pull)))))
 const cues=buildMechanics(buildAnalysis(data,6000),6000)
 assert.deepEqual(cues.map(c=>c.facing),[0,undefined,undefined])
 assert.equal(cues[0].end,1600)
 assert.equal(areaFor(cues[0],{x:1,y:1},null).angle,0)
})

test('挥砍合并命中事件，方向缺失时只沿有效目标示意，回拖不会留下范围',()=>{
 const cues=buildMechanics(model([swing,{...swing,spellId:1295687,t:1600}]),8000)
 assert.equal(cues.length,1)
 const [c]=frameAt(cues,1200).active
 const source={x:0,y:1}
 assert.equal(areaFor(c,source,null),null)
 assert.equal(areaFor(c,null,source),null)
 assert.deepEqual(areaFor(c,source,{x:0,y:10}),{center:source,angle:Math.PI/2,radius:100})
 assert.equal(frameAt(cues,3000).active.length,0)
 assert.equal(frameAt(cues,0).next,c)
})

test('点名与实际移除时间绑定，范围跟随被点名者，缺少移除时不编造到期时间',()=>{
 const cues=buildMechanics(model([{...mark,end:2000,target:null}],[mark,{...mark,t:7000,removed:false,end:10000}]),10000)
 assert.equal(cues.length,2)
 assert.equal(frameAt(cues,6000).active.length,0)
 assert.equal(frameAt(cues,9000).active[0].end,null)
 const [c]=frameAt(cues,2500).active,target={x:10,y:9}
 assert.deepEqual(areaFor(c,null,target),{center:target,radius:3})
 assert.equal(areaFor(c,target,null),null)
})

test('同一波吸引共用一个跳转点，各自连接真实首领，独立结束',()=>{
 const a={...mark,spellId:1292375,spell:'原始吸引'}
 const cues=buildMechanics(model([], [a,{...a,t:2010,source:'c',target:'d',spellId:1292376,end:7000}]),8000)
 const jump=frameAt(cues,500).next.jump
 assert.equal(jump,2010)
 assert.deepEqual(frameAt(cues,jump).active.map(c=>[c.source,c.target]),[['c','d'],['b','a']])
 assert.equal(frameAt(cues,jump).next,undefined)
 assert.equal(frameAt(cues,6100).active.length,1)
 assert.equal(frameAt(cues,7200).prev.jump,jump)
})

test('打断不产生落地余波，缺失成功时无虚假读条，旧日志仍能看已记录的点名',()=>{
 const cues=buildMechanics(model([{...swing,status:'已打断'},{...swing,t:4000,end:undefined}]),9000)
 assert.equal(frameAt(cues,1600).active.length,0)
 assert.equal(frameAt(cues,4100).active[0].end,undefined)
 const old=buildAnalysis({players:[{id:'a'}],enemies:[{id:'b'}],focus:['b'],
  events:[{id:'b',action:'施放',target:'a',t:133,spell:'神圣打击',spellId:13953}]},5000)
 const [c]=buildMechanics(old,5000)
 assert.equal(c.target,'a')
 assert.equal(areaFor(c,{x:1,y:2},{x:3,y:4}),null)
})

test('混乱之雨合并全团效果，保留小怪相位爆炸，忽略玩家同名施法',()=>{
 const rain={...mark,spell:'混乱之雨',spellId:1295722}
 const imp={...swing,source:'imp',target:null,spellId:1296425,spell:'相位爆炸'}
 const cues=buildMechanics(model([imp,{...imp,source:'a'}],[rain,{...rain,target:'d'}]),10000)
 assert.equal(cues.length,2)
 assert.equal(cues[0].rule.radius,10)
 assert.equal(cues[1].target,null)
 assert.equal(cues[1].kind,'group')
})

test('没有施法记录时可回顾技能命中，跳过普攻、非首领和非玩家目标',()=>{
 const hit={spell:'岩浆喷溅',spellId:23379,source:'b',target:'a',t:500}
 const cues=buildMechanics({...model([]),taken:[hit,{...hit,spellId:0},{...hit,source:'a'},{...hit,target:'c'}]},5000)
 assert.equal(cues.length,1)
 assert.equal(cues[0].kind,'hit')
 assert.equal(frameAt(cues,499).active.length,0)
 assert.equal(frameAt(cues,500).active.length,1)
})
