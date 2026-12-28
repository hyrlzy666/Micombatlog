import test from 'node:test'
import assert from 'node:assert/strict'
import {readProfile,buildTalents,validProfile,memberFor,snapshotGear,differences} from '../public/talent.mjs'
import {talentIndex} from '../public/talent-index.mjs'
import {mergeFights,reports} from '../public/gear.mjs'
import {parseTalentData} from '../talents.mjs'
import {wclData} from '../public/forecast.mjs'
import {buildPair} from '../simulate.mjs'

const raw='COMBATANT_INFO,Player-1,1,162,155,326,357,218,0,0,0,35,35,35,0,0,0,0,0,0,0,0,0,0,5557,1489,[(104734,129394,3),(104773,129433,3)],(0,0,0,0),[(1,60,(),(),()),(2,63,(8218,2627,0),(),())],[]'
test('无限服属性及永久附魔独立解析，旧装备数组保持兼容',()=>{
 const p=readProfile(raw)
 assert(validProfile(p))
 assert.deepEqual(p.stats,[162,155,326,357,218,5557])
 assert.deepEqual(p.enchants,[0,8218])
 assert.deepEqual(snapshotGear({profile:p,gear:[[1,60],[2,63]]}),[[1,60,0],[2,63,8218]])
 assert.equal(buildTalents(p.talents).cls,'shaman')
 assert.deepEqual(buildTalents(p.talents).points,[3,0,3])
 assert(!validProfile({...p,stats:[3]}))
 assert(!buildTalents([[104734,1,3]]).code)
 assert(!buildTalents([[104734,129394,4]]).code)
 assert(!readProfile('COMBATANT_INFO,Player-1,0,(),[]'))
})
test('同系等点数改点也能识别，调换节点顺序不产生误报',()=>{
 const p=readProfile(raw)
 const q={...p,talents:[...p.talents].reverse()}
 assert.equal(differences(q,p).talents.length,0)
 const x={...p,stats:[170,...p.stats.slice(1)],talents:[[104734,129394,3],[104772,129432,3]]}
 assert.deepEqual(buildTalents(p.talents).points,buildTalents(x.talents).points)
 const changes=differences(x,p)
 assert.equal(changes.talents.length,2)
 assert.deepEqual(changes.stats,[{i:0,old:162,value:170}])
})
test('补录旧快照时角色资料去重，跨区重名不自动归并',()=>{
 const r={id:'s',date:'2026-12-25',members:[],rows:[]}
 const f={stamp:'20:00:00',boss:'首领',result:'击杀',people:[{guid:'p',gear:[[1,10]]}]}
 const args=[r,[f],new Map([['p','甲']]),()=> 'x',true]
 mergeFights(...args)
 f.people[0].profile=readProfile(raw)
 mergeFights(...args);mergeFights(...args)
 const snaps=reports([r])[0].snapshots
 assert.equal(snaps.length,1);assert.equal(snaps[0].profile.stats[5],5557)
 assert.equal(memberFor([{person:'甲-一区'},{person:'甲-二区'}],'甲'),undefined)
})
test('Wowhead 资料按节点和等级读取，不执行响应脚本',()=>{
 const response='WH.setPageData("wow.talentCalcClassic.classicplus.data",'+JSON.stringify({
  talents:{1:{104734:{id:104734,name:'测试',icon:'spell_nature_sleep',ranks:[1223033,1223033,1223033],descriptions:{3:'<!--level-->等级三'}}}}
 })+');throw Error()'
 assert.equal(parseTalentData(response)[104734].desc[2],'等级三')
})
test('WCL 击杀事件与 Forever 的节点顺序一致，换装前后使用同一天赋',()=>{
 const report=wclData({fights:[{id:1,kill:true,name:'测试',startTime:0,endTime:30000}],table:{entries:[{name:'甲',id:3,total:4000}]},events:{data:[{sourceID:3,talentTree:[{id:11069,rank:5},{id:6057,rank:2}]}]}})
 const b=buildTalents(report.players[0].talents)
 assert.equal(b.code,'2-05')
 assert.equal(b.spec,'fire')
 const pair=buildPair({spec:b.spec,duration:30,usePreset:true,talents:b.code,items:[{id:17078}]})
 for(const v of [pair.before,pair.after])assert.equal(v.raid.parties[0].players[0].talentsString,b.code)
 const nodes=Object.values(talentIndex).flat(2)
 assert.equal(nodes.length,467)
 assert.equal(new Set(nodes.map(n=>n[0])).size,nodes.length)
})
