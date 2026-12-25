import assert from 'node:assert/strict'
import test from 'node:test'
import {reports,readFights,mergeFights,parseGear} from '../public/gear.mjs'
import {stats,validate} from '../public/model.mjs'
import {sample} from './log.mjs'
import {catalog,image} from '../wowhead.mjs'
test('公会、个人及双向往来分别记账，无收支成员保留',()=>{
 const rows=[{person:'甲',kind:'in',amount:888},{person:'甲',kind:'out',scope:'both',amount:100},{person:'甲',kind:'in',scope:'both',amount:30},{person:'甲',kind:'out',scope:'personal',amount:5},{person:'甲',kind:'loot',status:'已分配',qty:2}]
 const [a,b]=reports([{members:['甲','乙'],rows}])
 assert.equal(stats(rows).net,818)
 assert.equal(a.in,100);assert.equal(a.out,35);assert.equal(a.loot,2);assert.equal(b.in,0)
})
test('按战斗提取完整装备、重复导入与未击杀',async()=>{
 const d=await readFights(new Blob([sample]))
 assert.equal(d.fights.length,2);assert.equal(d.players[0].name,'测试甲-一区')
 const map=new Map([[d.players[0].guid,'测试甲']])
 const r={name:'深穴',id:'raid',date:'2026-12-24',members:[],rows:[]}
 let i=0
 mergeFights(r,d.fights,map,()=>String(++i))
 validate({guild:'测试',raids:[r]})
 assert.throws(()=>mergeFights(r,d.fights,map,()=>String(++i)))
 const [p]=reports([r])
 assert.equal(p.snapshots[0].result,'未击杀')
 assert.equal(p.snapshots[1].result,'击杀')
 assert.deepEqual(p.snapshots[1].changes,[{i:15,old:17075,id:17068}])
 assert.equal(p.loot,0)
 const split=[{...r,id:'2',fights:[r.fights[1]]},{...r,fights:[r.fights[0]]}]
 assert.equal(reports(split)[0].changes,1)
 assert.equal(parseGear('[(1,1,(),(),())]'),null)
})
test('Wowhead 无限服图标与属性',async()=>{
 const list=await catalog()
 assert.ok(list.length>=16)
 const sword=list.find(d=>d.id===17075)
 assert.equal(sword.level,70);assert.ok(sword.desc.some(s=>s.includes('93 - 175')))
 for(const d of list)assert.equal((await image(d.id))[0],255)
})
