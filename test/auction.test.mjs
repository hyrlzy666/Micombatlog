import test from 'node:test'
import assert from 'node:assert/strict'
import {auctionPlan,applySettlement,matchMember} from '../public/auction.mjs'
import {lootFromChat,mergeRaid} from '../public/raid-log.mjs'
import {reports,readFights} from '../public/gear.mjs'
import {validate,stats} from '../public/model.mjs'
import {sample} from './log.mjs'

const pulls=[{start:Date.UTC(2026,11,25,20,0),duration:60000,result:'击杀',boss:'首领'}]
const members=['甲-一区-普通-CN','乙-二区-普通-CN']
let seq=0
const uid=()=>String(++seq)
const log=msgs=>msgs.map((s,i)=>'12/25 20:01:'+String(i+1).padStart(2,'0')+'.000  |Hchannel:RAID|h[团队领袖]|h 团长： '+s).join('\n')
function plan(msgs,r={members,rows:[],id:'raid',name:'测试',date:'2026-12-25'}){
 const text=log(msgs)
 const rows=lootFromChat(text,pulls)
 const cases=auctionPlan(text,pulls,rows,r.members,r)
 mergeRaid(r,null,[],rows,uid)
 const apply=(decisions=new Map(cases.filter(c=>!c.reason).map(c=>[c.key,c.options[0]])))=>{
  applySettlement(r,cases,decisions,uid)
  validate({guild:'测试',raids:[r]})
 }
 return {r,cases,apply}
}
test('同名跨服、不同分隔符和非高级日志',async()=>{
 assert.equal(matchMember('甲 一区',members),members[0])
 assert.equal(matchMember('甲',[...members,'甲-三区']),'')
 assert.equal(matchMember('甲 三区',members),'')
 const data=await readFights(new Blob([sample.replaceAll('COMBATANT_INFO','UNKNOWN')]))
 assert.deepEqual(data.participants,['测试甲-一区'])
})
test('流拍后重拍、重复公告、确认工资和补贴按个人与团队双向记账',()=>{
 const msgs=['1: 戒指 (70)','{rt7}流拍{rt7} 戒指','{rt6}拍卖成功{rt6} 戒指 甲 一区 1,020','拍卖成功 戒指 甲 一区 1020','——通报账单——','< 收 {rt1} 入 >','戒指 甲 一区 1020','< 支 {rt3} 出 >','坦克补贴 乙 二区 20','< 工 资 >','分钱人数：2人','人均工资：500']
 const {r,cases,apply}=plan(msgs)
 assert.equal(cases.length,3)
 apply()
 assert.equal(r.settlements.filter(s=>!s.done).length,2)
 assert.equal(stats(r.rows).net,10200000)
 assert.equal(r.rows[0].person,members[0])
 const pending=r.settlements.filter(s=>!s.done)
 applySettlement(r,pending,new Map(pending.map(c=>[c.key,{...c.options[0],people:members}])),uid)
 const [a,b]=reports([r])
 assert.deepEqual([a.loot,a.in,a.out,b.in,stats(r.rows).net],[1,5000000,10200000,5200000,0])
 assert.equal(plan(msgs,r).cases.length,0)
 validate({guild:'测试',raids:[r]})
})
test('打包交易和流拍冲突均暂缓，按账单合并金额只入账一次',()=>{
 const {cases,r,apply}=plan(['1: 腰带 (65)','2: 肩铠 (70)','3: 护符 (70)','拍卖成功 腰带 甲 一区 100','拍卖成功 肩铠 甲 一区 900','拍卖成功 护符 乙 二区 200','通报账单','腰带 甲 一区 打包交易','肩铠 甲 一区 1000','流拍：护符'])
 assert.equal(cases.filter(c=>c.group).length,2)
 apply()
 assert.equal(r.rows.length,3)
 assert.equal(r.settlements.filter(s=>!s.done).length,3)
 assert.throws(()=>apply(new Map([[cases[0].key,cases[0].options[0]]])),/打包交易/)
 apply(new Map(cases.map(c=>[c.key,c.options[1]])))
 assert.equal(stats(r.rows).in,10000000)
 assert.equal(reports([r])[0].loot,2)
 assert.match(r.rows[2].note,/流拍/)
})
test('重复名称、名单外买家、已有分配及不同日期均不自动记账',()=>{
 const msgs=['1: 胸甲 (72)','2: 胸甲 (72)','拍卖成功 胸甲 甲 一区 200','3: 剑 (70)','拍卖成功 剑 陌生人 400']
 const {cases,r,apply}=plan(msgs)
 assert.equal(cases.length,3)
 assert(cases.every(c=>c.reason))
 apply()
 assert.equal(r.rows.length,3)
 assert.throws(()=>apply(new Map(cases.slice(0,2).map(c=>[c.key,c.options[0]]))),/同一拍卖/)
 assert.equal(auctionPlan(log(msgs).replaceAll('12/25','12/24'),pulls,r.rows,members).length,0)
 const prev=plan(['1: 剑 (70)']).r
 Object.assign(prev.rows[0],{status:'已分配',person:members[0]})
 plan(['1: 剑 (70)','拍卖成功 剑 乙 二区 500'],prev).apply()
 assert.equal(prev.rows[0].person,members[0])
 assert.equal(prev.rows.length,1)
})
test('后续账单与已有成交不一致时保留旧流水，确认后更新',()=>{
 const msgs=['1: 戒指 (70)','拍卖成功 戒指 甲 一区 300']
 const old=plan(msgs)
 old.apply()
 const update=plan([...msgs,'通报账单','戒指 乙 二区 350'],old.r)
 update.apply()
 assert.equal(stats(old.r.rows).in,3000000)
 const [s]=old.r.settlements
 assert.equal(s.done,false)
 applySettlement(old.r,[s],new Map([[s.key,s.options[1]]]),uid)
 assert.equal(stats(old.r.rows).in,3500000)
 assert.equal(old.r.rows[0].person,members[1])
})
test('跨年战斗只采纳关联首领的团长消息，忽略世界频道',()=>{
 const p=[{...pulls[0],start:Date.UTC(2026,11,31,23,58,59)}]
 const s='01/01 00:00:02.123  [团队领袖] 团长： 1: 盾牌 (70)\n01/01 00:03:05.123  [世界频道] 路人： 拍卖成功 盾牌 乙 二区 800\n01/01 00:05:05.123  [团队领袖] 团长： 拍卖成功 盾牌 甲 一区 500'
 const [c]=auctionPlan(s,p,lootFromChat(s,p),members)
 assert.equal(c.options.length,1)
 assert.equal(c.options[0].amount,5000000)
})
