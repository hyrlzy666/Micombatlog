// Run from project root with an extracted wowsims/forever v1.0.136 source tree.
import {readFileSync,writeFileSync,copyFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
const root=resolve(process.argv[2]),out=resolve('tools/forever')
const read=path=>JSON.parse(readFileSync(root+'/'+path,'utf8'))
const siml=path=>JSON.parse(execFileSync(out+'/wowsimcli.exe',['siml','parse','-json','ui/specs/'+path+'.siml'],{cwd:root,env:{...process.env,DO_NOT_TRACK:'1',SENTRY_DSN:''}}))
const base=siml('druid/balance/defaults')
const profiles={}
function add(code,d,rotation){
 if(rotation)d.player.rotation=rotation
 if(!d.player.rotation.priorityList?.length)throw Error(code)
 const {raidBuffs,partyBuffs,debuffs,player}=d
 delete player.name
 profiles[code]={raid:{parties:[{players:[player],buffs:partyBuffs}],buffs:raidBuffs,debuffs},encounter:{...base.encounter,durationVariation:0},simOptions:{iterations:800,randomSeed:19260817}}
}
add('balance',base)
for(const [key,folder,useAPL] of [['shadow','priest/dps'],['elemental','shaman/elemental'],['enhance','shaman/enhancement'],['ret','paladin/retribution',true],['hunter','hunter/dps',true]])
 add(key,siml(folder+'/defaults'),useAPL?siml(folder+'/apls/default.apl'):null)
for(const [k,f] of [['aff','aff_wrack'],['destruction','destro'],['demo','demo_shadow_brand']]){
 const d=read('ui/specs/warlock/dps/builds/'+f+'.build.json')
 d.player.equipment=read('ui/specs/warlock/dps/gear_sets/'+f+'.gear.json')
 add(k,d)
}
for(const [key,cls,spec,gear,apl,talents] of [
 ['arcane','Mage','mage','raidArcane','arcane','050205223101311531-5500003-003'],
 ['fire','Mage','mage','raidFire','deepFire','0502052001001-55500001230133031-003'],
 ['frost','Mage','mage','raidFrost','frost','203205-3-053500031121331251'],
 ['arms','Warrior','dpsWarrior','bis_arms','arms','30303213132215201-05050005012-1'],
 ['fury','Warrior','dpsWarrior','bis_fury','fury','30303213102-050530035122100231'],
 ['combat','Rogue','rogue','sinister/sinister_ar','default','00530320201-3200132202012321551'],
 ['cat','Druid','feralCatDruid','cat','adaptive','050021-53200032123012125001-055']
]){
 const folder='ui/specs/'+cls.toLowerCase()+'/dps/'
 const melee=cls!=='Mage'
 const equipment=key==='cat'?siml('druid/feralcat/gear_sets/cat.gear'):read(folder+'gear_sets/'+gear+'.gear.json')
 add(key,{raidBuffs:base.raidBuffs,debuffs:base.debuffs,player:{race:melee?'RaceNightElf':'RaceGnome',class:'Class'+cls,buffs:{greaterBlessingOfKings:true},talentsString:talents,[spec]:{options:{classOptions:{}}},reactionTimeMs:150,distanceFromTarget:melee?4:20,equipment}},
  key==='cat'?siml('druid/feralcat/apls/adaptive.apl'):read(folder+'apls/'+apl+'.apl.json'))
}
copyFileSync(root+'/LICENSE',out+'/LICENSE')
writeFileSync(out+'/profiles.json',JSON.stringify(profiles))
writeFileSync(out+'/gear.json',JSON.stringify(Object.fromEntries(read('assets/database/db.json').items.filter(d=>d.type).map(d=>[d.id,[d.type,d.handType||0,d.unique?1:0,d.armorType||0,d.classAllowlist||[],d.name]]))))

