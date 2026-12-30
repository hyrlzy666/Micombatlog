import {test} from 'node:test'
import assert from 'node:assert/strict'
import {enchantReport,enchantAt,linkHands,temporaryName,rangedType} from '../public/enchants.mjs'
import {readProfile,validProfile} from '../public/talent.mjs'
import {mergeFights,reports} from '../public/gear.mjs'

function sample(){
 const gear=Array.from({length:19},(_,i)=>[i===16?0:i+1,60])
 const enchants=gear.map(()=>0)
 enchants[1]=8218;enchants[4]=8492;enchants[15]=1900
 return {gear,profile:{enchants,stats:[1,2,3,4,5,6],talents:[]}}
}
test('只统计已穿戴且可检查的栏位，含无限服项链和护甲片',()=>{
 const s=sample(),a=enchantReport(s,null,new Map([[18,{desc:['远程 魔杖']}]]))
 assert.equal(a.total,10)
 assert.equal(a.ok,3)
 assert.equal(a.missing.length,7)
 assert.equal(a.slots[1].text,'法术强度 +6')
 assert.match(a.slots[4].text,/法术强度 \+6 · 护甲 \+40/)
 assert.equal(a.slots[15].text,'十字军')
 assert.equal(a.slots[16].kind,'empty')
 assert.equal(a.slots[10].kind,'skip')
 assert.equal(a.slots[17].kind,'skip')
})
test('弓、枪、弩需要瞄准镜，圣物和投掷不需要，缺失物品类型时不猜测',()=>{
 for(const line of ['远程 枪','远程 弓','远程 弩'])assert.equal(rangedType({desc:[line]}),true)
 for(const line of ['远程 魔杖','圣物 图腾','投掷 投掷'])assert.equal(rangedType({desc:[line]}),false)
 const s=sample()
 assert.equal(enchantAt(s,17).kind,'unknown')
 assert.equal(enchantAt(s,17,new Map([[18,{desc:['远程 弓']}]] )).kind,'missing')
 s.profile.enchants[17]=664
 assert.match(enchantAt(s,17).text,/瞄准镜/)
})
test('未记录、未附魔及暂未收录的效果 ID 三者独立',()=>{
 const s=sample()
 assert.equal(enchantAt(s,2).kind,'missing')
 s.profile.enchants[2]=999999
 assert.equal(enchantAt(s,2).text,'附魔 #999999')
 delete s.profile
 const r=enchantReport(s)
 assert.equal(r.total,0)
 assert.equal(r.unknown.length,11)
 assert.equal(r.complete,false)
 assert.equal(r.missing.length,0)
})
test('同件装备新增附魔有前后差异，不算换装，临时效果不计入永久覆盖率',()=>{
 const a=sample(),b=sample()
 b.profile.enchants[7]=852
 b.profile.hands=[2627,null]
 const rows=[a,b].map((v,i)=>({id:String(i),stamp:'10:00:0'+i,boss:'首领',people:[{...v,person:'测试'}]}))
 const [player]=reports([{id:'r',date:'2026-12-12',fights:rows,rows:[],members:['测试']}])
 assert.equal(player.changes,0)
 const r=enchantReport(player.snapshots[1],player.snapshots[0])
 assert.equal(r.changed.length,1)
 assert.equal(r.changed[0].before.text,'未附魔')
 assert.equal(r.changed[0].text,'耐力 +5')
 assert.equal(temporaryName(b.profile.hands[0]),'巫师之油')
 assert.equal(enchantReport(b,{gear:a.gear}).changed.length,0)
})
test('新快照主副手区分临时、永久与空槽，旧快照可以补录且重复导入幂等',()=>{
 const s=sample()
 const items=s.gear.map(([id,lvl],i)=>'('+id+','+lvl+',('+(i===15?'1900,1643,0':'')+'),(),())')
 const profile=readProfile('COMBATANT_INFO,Player-1,'+'0,'.repeat(24)+'[],['+items.join(',')+'],[]')
 assert.equal(profile.enchants[15],1900)
 assert.deepEqual(profile.hands,[1643,null])
 assert.equal(validProfile(profile),true)
 assert.equal(validProfile({...profile,hands:['abc',null]}),false)
 const old={...profile};delete old.hands
 const f={boss:'首领',stamp:'12:01:01',people:[{person:'甲',gear:s.gear,profile:old}]}
 const book={fights:[f]}
 const apply=()=>mergeFights(book,[{...f,people:[{guid:'1',gear:s.gear,profile}]}],new Map([['1','甲']]),()=>'',true)
 assert.equal(apply(),1);assert.equal(apply(),0)
 assert.deepEqual(f.people[0].profile.hands,[1643,null])
})
test('回放的临时效果按导入时的别名关联，重名不合并',()=>{
 const data={players:[{name:'a',preparation:{hands:[2627,0]}},{name:'b',preparation:{hands:[1643,0]}}]}
 const pull={players:[{person:'甲'},{person:'乙'}]}
 assert.deepEqual(linkHands(pull,data).get('乙'),[1643,0])
 pull.players[0].person='乙'
 assert.equal(linkHands(pull,data).get('乙'),null)
})
