import test from 'node:test'
import assert from 'node:assert/strict'
import {indexLog,readPull} from '../public/replay-log.mjs'
import {pack,unpack,pullRecord} from '../public/raid-log.mjs'
import {summarize,liveSummary,cumulativeSeries} from '../public/replay-stats.mjs'

test('回放保存有效治疗、过量治疗和有效伤害，近战不重复，排除归属不明的宠物',async()=>{
 const source='Player-1,"甲",0,0,',target='Player-2,"乙",0,0,',npc='Creature-1,"怪物",0,0,'
 const heal='5,"治疗",2,Player-2,0,230,500,1,2,3,0,0,0,1,2,3,0,-40,100,0,1,63,'
 const file=new Blob([[
  '00.000  ENCOUNTER_START,1,"怪物",1,20',
  '00.100  SWING_DAMAGE,'+source+npc+'120,120,0',
  '00.101  SWING_DAMAGE_LANDED,'+source+npc+'120,120,0',
  '01.100  SPELL_PERIODIC_DAMAGE,'+source+npc+'6,"燃烧",4,100,100,20',
  '02.010  SPELL_HEAL,'+source+target+heal+'200,200,70,0,nil',
  '02.011  SPELL_HEAL,Pet-1,"宠物",0,0,'+target+heal+'200,200,70,0,nil',
  '02.400  SPELL_PERIODIC_HEAL,'+source+target+heal+'25,25,25,0,nil',
  '03.000  ENCOUNTER_END,1,"怪物",1,20,1'
 ].map(line=>'12/25/2026 19:00:'+line).join('\n')])
 const {pulls}=await indexLog(file)
 const parsed=await readPull(file,pulls[0])
 const {players}=unpack(JSON.parse(JSON.stringify(pack(parsed))))
 const data=summarize(players,3000,0,3000,players[0],1000)
 assert.deepEqual(data.series,[[120,80,0],[0,0,130]])
 assert.equal(data.rows[1][0].over,95)
 assert.equal(data.rows[1][0].skills.get('治疗'),130)
 assert.equal(data.team[0],players[0].damage)
})
test('区间交界只计一次，包含结束事件，选择团员只过滤曲线和技能',()=>{
 const first={output:[[0,0,50,0,'A'],[2000,1,10,10,'B'],[4000,1,30,0,'B']]}
 const players=[first,{output:[[1000,0,80,0,'C'],[2100,1,50,0,'D']]},{player:true}]
 const left=summarize(players,4000,0,2000)
 const right=summarize(players,4000,2000,4000,first,1000)
 assert.deepEqual(left.team,[130,0])
 assert.deepEqual(right.team,[0,90])
 assert.deepEqual(right.total,[0,40])
 assert.deepEqual(right.series[1],[10,30])
 assert.equal(right.rows[1][1].skills.get('B'),40)
 assert.equal(right.rows[1][0].value,50)
 assert.deepEqual(summarize(players,4000).team,[130,90])
})
test('实时 DPS 和有效 HPS 从开战算到回放时刻，包含当前事件，排除未来事件',()=>{
 const a={output:[[0,0,40,0,'A'],[1000,0,200,0,'A'],[4000,1,90,30,'B'],[4001,1,900,0,'C']]}
 const b={output:[[2200,0,120,0,'D'],[3000,1,30,10,'E']]}
 const roster=[a,b,{}]
 const live=liveSummary(roster,4000,a)
 assert.deepEqual(live.team,[360,120])
 assert.deepEqual(live.rates,[60,22.5])
 assert.deepEqual(live.teamRates,[90,30])
 assert.equal(live.rows[0][0].u,a)
 assert.equal(live.rows[0][0].value,240)
 assert.deepEqual([...live.rows[1][0].skills],[['B',90]])
 assert.equal(live.rows[1][0].over,30)
 assert.deepEqual(liveSummary(roster,4000).rates,[90,30])
 assert.deepEqual(cumulativeSeries(roster,2000,4000,null,1000),[[120,120,90],[0,10,30]])
 assert.deepEqual(cumulativeSeries(roster,0,4000,a,1000),[[0,240,120,80,60],[0,0,0,0,22.5]])
 assert.deepEqual(cumulativeSeries(roster,0,4000,null,3000).map(s=>s.at(-1)),live.teamRates)
 assert.deepEqual(liveSummary(roster,500).teamRates,[80,0])
 assert.deepEqual(liveSummary(roster,0).teamRates,[0,0])
})

test('按实际吸收时刻计入施盾者，支持普攻与法术，不重复统计伤害字段和施法量',async()=>{
 const boss='Creature-1,"首领",0,0,',tank='Player-1,"坦克",0,0,',priest='Player-2,"牧师",0,0,'
 const shield='10901,"真言术：盾",2,',attack='991,"冲击",4,'
 const file=new Blob([[
  '00.000  ENCOUNTER_START,2,"首领",1,20',
  '00.100  SPELL_CAST_SUCCESS,'+priest+tank+shield+'0',
  '00.500  SPELL_HEAL,'+priest+tank+'7,"治疗",2,100,100,30,0,nil',
  '01.000  SWING_MISSED,'+boss+tank+'ABSORB,nil,80',
  '01.000  SPELL_ABSORBED,'+boss+tank+priest+shield+'80,230,nil',
  '02.000  SPELL_DAMAGE,'+boss+tank+attack+'60,100,0,4,0,0,40',
  '02.000  SPELL_ABSORBED,'+boss+tank+attack+priest+shield+'40,100,nil',
  '02.000  SPELL_ABSORBED,'+boss+tank+attack+tank+'13033,"寒冰护体",16,10,100,nil',
  '02.100  SPELL_HEAL_ABSORBED,'+boss+tank+attack+priest+shield+'90,200,nil',
  '02.200  SPELL_ABSORBED,'+boss+'Pet-1,"宠物",0,0,'+priest+shield+'30,100,nil',
  '02.300  SPELL_ABSORBED,'+boss+tank+boss+shield+'99,100,nil',
  '02.400  SPELL_ABSORBED,'+boss+tank+priest+shield+'-1,100,nil',
  '02.500  UNIT_DIED,'+boss+tank+'0',
  '03.000  ENCOUNTER_END,2,"首领",1,20,1'
 ].map(l=>'12/26/2026 19:00:'+l).join('\n')])
 const {pulls}=await indexLog(file)
 const archive=JSON.stringify(pack(await readPull(file,pulls[0])))
 assert.doesNotMatch(archive,/Player-|Creature-/)
 const data=unpack(JSON.parse(archive))
 assert.equal(data.includesAbsorbs,true)
 const {players,deaths}=data
 const caster=players.find(u=>u.name==='牧师')
 const all=summarize(players,3000,0,3000,caster,1000)
 assert.deepEqual(all.team,[0,200])
 assert.deepEqual(all.total,[0,190])
 assert.deepEqual(all.series[1],[70,80,40])
 const row=all.rows[1][0]
 assert.equal(row.u,caster)
 assert.equal(row.absorbed,120)
 assert.equal(row.over,30)
 assert.equal(row.skills.get('真言术：盾'),120)
 assert.equal(summarize(players,3000,1000,2000).rows[1][0].absorbed,80)
 assert.equal(liveSummary(players,999).rows[1][0].absorbed,0)
 const live=liveSummary(players,2000,caster)
 assert.equal(live.teamRates[1],100)
 assert.equal(live.rates[1],95)
 assert.equal(live.rows[1][0].absorbed,120)
 assert.deepEqual(cumulativeSeries(players,0,3000,caster,1000)[1],[0,150,95,190/3])
 assert.equal(deaths[0].spell,'冲击')
 const recent=deaths[0].recent.filter(e=>e.absorb)
 assert.deepEqual(recent.map(e=>e.amount),[80,40,10])
 assert.equal(recent[0].sourceId,caster.id)
 assert.equal(recent[0].hp,null)
})

test('同名宠物按 GUID 归属，后出现的主人和嵌套召唤可追溯，实时、选区和跑分统一计入',async()=>{
 const a='Player-1,"甲",0,0,',b='Player-2,"乙",0,0,',boss='Creature-1,"怪物",0,0,'
 const cat='Pet-1,"猫",0,0,',other='Pet-2,"猫",0,0,',totem='Creature-3,"图腾",0,0,'
 const block='Pet-1,Player-1,230,500,1,2,3,0,0,0,1,2,3,0,-40,100,0,1,63'
 const file=new Blob([[
  '00.000  SPELL_SUMMON,'+b+other+'9,"召唤",2',
  '00.100  SWING_DAMAGE,'+other+boss+'500,500,0',
  '01.000  ENCOUNTER_START,1,"怪物",1,20',
  '01.050  SPELL_DAMAGE,'+a+boss+'1,"撕咬",1,25,25,0',
  '01.100  SWING_DAMAGE,'+cat+boss+'80,80,0',
  '01.101  SWING_DAMAGE_LANDED,'+cat+boss+'80,80,5',
  '01.200  SWING_DAMAGE,'+other+boss+'10,10,0',
  '01.300  SPELL_PERIODIC_HEAL,'+cat+b+'5,"灵魂联结",2,100,100,30,0,nil',
  '01.400  SPELL_SUMMON,'+cat+totem+'9,"召唤",2',
  '01.500  SPELL_ABSORBED,'+boss+b+totem+'6,"护盾",2,20,200,nil',
  '01.700  UNIT_DIED,'+boss+b+'0',
  '02.000  SPELL_DAMAGE,'+cat+boss+'1,"撕咬",1,50,50,0',
  '02.400  SPELL_CAST_SUCCESS,'+cat+boss+'2,"潜伏",2,'+block,
  '03.000  ENCOUNTER_END,1,"怪物",1,20,1'
 ].map(line=>'12/25/2026 19:00:'+line).join('\n')])
 const [p]=(await indexLog(file)).pulls
 const parsed=await readPull(file,p)
 assert.deepEqual(pullRecord(p,parsed,'x').players.map(p=>p.actual),[75,5])
 const bytes=JSON.stringify(pack(parsed))
 assert.doesNotMatch(bytes,/(Pet|Creature|Player)-\d/)
 const {players,deaths,includesPets}=unpack(JSON.parse(bytes))
 assert.equal(includesPets,true)
 assert.equal(players.length,2)
 assert.deepEqual(deaths[0].recent.map(e=>e.petOwnerId),[players[0].id,players[0].id])
 const view=summarize(players,2000,0,2000,players[0],1000)
 assert.deepEqual(view.team,[160,90])
 assert.deepEqual(view.series,[[100,50],[90,0]])
 assert.deepEqual(view.rows[0].map(r=>r.pet),[125,10])
 assert.equal(view.rows[0][0].skills.get('猫 · 撕咬'),50)
 assert.equal(view.rows[0][0].skills.get('撕咬'),25)
 assert.equal(view.rows[1][0].over,30)
 assert.equal(view.rows[1][0].absorbed,20)
 assert.equal(view.rows[1][0].pet,90)
 assert.deepEqual(summarize(players,2000,1000,2000).team,[50,0])
 const live=liveSummary(players,500,players[0])
 assert.deepEqual(live.rates,[200,180])
 assert.equal(live.rows[1][0].skills.get('图腾 · 护盾'),20)
 assert.deepEqual(cumulativeSeries(players,0,2000,players[0],1000)[0],[0,150,75])
})
test('有冲突、循环召唤或只有目标的归属信息时不猜测主人',async()=>{
 const a='Player-1,"甲",0,0,',b='Player-2,"乙",0,0,'
 const x='Pet-1,"宠物",0,0,',y='Creature-2,"召唤物",0,0,',z='Creature-3,"召唤物",0,0,'
 const file=new Blob([[
  '00.000  ENCOUNTER_START,1,"怪物",1,20',
  '00.010  SPELL_HEAL,'+a+b+'9,"治疗",1,100,100,0',
  ...[a+x,b+x,y+z,z+y].map(pair=>'00.100  SPELL_SUMMON,'+pair+'3,"召唤",2'),
  ...[x,y,z].map(src=>'00.200  SPELL_DAMAGE,'+src+'Creature-1,"怪物",0,0,4,"撕咬",2,50,50,0'),
  '00.300  SPELL_HEAL,Pet-4,"宠物",0,0,'+b+'9,"治疗",1,Player-2,Player-1,230,500,1,2,3,0,0,0,1,2,3,0,-40,100,0,1,63,100,100,0',
  '01.000  ENCOUNTER_END,1,"怪物",1,20,1'
 ].map(line=>'12/25/2026 19:00:'+line).join('\n')])
 const {players}=await readPull(file,(await indexLog(file)).pulls[0])
 assert.deepEqual(summarize(players,1000).team,[0,100])
})
