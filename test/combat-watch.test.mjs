import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtemp,writeFile,appendFile,unlink,rmdir,readdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {sample} from './log.mjs'
import {createCombatWatch} from '../combat-watch.mjs'

const zone='12/24/2026 21:00:00.123+8  ZONE_CHANGE,249,"巢穴",9\n'
const [one,two]=[sample.split('\n').slice(0,4).join('\n')+'\n',sample.split('\n').slice(4).join('\n')+'\n']
async function fixture(t,raids=[]){
 const dir=await mkdtemp(join(tmpdir(),'raid-watch-'))
 const file=join(dir,'WoWCombatLog-122426_210000.txt')
 const db=new DatabaseSync(':memory:')
 db.exec('CREATE TABLE book(id INTEGER PRIMARY KEY,rev INTEGER,content TEXT); CREATE TABLE replays(key TEXT PRIMARY KEY,created INTEGER,data BLOB)')
 db.prepare('INSERT INTO book VALUES(1,0,?)').run(JSON.stringify({guild:'测试',raids}))
 const book=()=>JSON.parse(db.prepare('SELECT content FROM book').get().content)
 t.after(async()=>{
  db.close()
  for(const f of await readdir(dir))await unlink(join(dir,f))
  await rmdir(dir)
 })
 return {dir,file,db,book,watch:createCombatWatch(db)}
}

test('监听从启用时起只导入结束的战斗，支持拆行、重启、旧文件和轮换去重',async t=>{
 const {dir,file,watch,book,db}=await fixture(t)
 const start=two.indexOf('ENCOUNTER_END')
 await writeFile(file,zone+one+two.slice(0,start))
 await watch.configure({enabled:true,dir})
 await appendFile(file,two.slice(start,start+12))
 await watch.poll()
 assert.equal(book().raids.length,0)
 await appendFile(file,two.slice(start+12))
 const restart=createCombatWatch(db)
 await Promise.all([restart.poll(),restart.poll()])
 assert.equal(restart.status().error,'')
 const [raid]=book().raids
 assert.equal(raid.name,'巢穴')
 assert.equal(raid.fights.length,1)
 assert.equal(raid.pulls[0].result,'击杀')
 assert.equal(raid.fights[0].people[0].gear[15][0],17068)
 const replay=JSON.parse(gunzipSync(db.prepare('SELECT data FROM replays WHERE key=?').get(raid.pulls[0].key).data))
 assert.equal(replay.players[0].name,'测试甲-一区')
 await writeFile(join(dir,'WoWCombatLog-next.txt'),zone+two)
 await writeFile(join(dir,'other.txt'),zone+one)
 await restart.poll()
 assert.equal(restart.status().count,1)
 await writeFile(file,zone+one)
 await restart.poll()
 assert.equal(book().raids[0].pulls.length,2)
 assert.equal(book().raids[0].pulls[0].result,'未击杀')
 assert.equal(db.prepare('select rev from book').get().rev,2)
})

test('监听时识别开战前的图腾，战外治疗不计入，伤害同步跑分基准',async t=>{
 const {dir,file,watch,db,book}=await fixture(t)
 const totem='Creature-4,"图腾",0,0,',player='Player-111-ABC,"测试甲-一区",0,0,'
 const heal='SPELL_HEAL,'+totem+player+'8,"治疗之泉",8,100,100,15'
 await watch.configure({enabled:true,dir})
 await writeFile(file,zone+'12/24/2026 21:34:57.000+8  SPELL_SUMMON,'+player+totem+'9,"召唤",2\n'+
  '12/24/2026 21:34:58.000+8  '+heal+'\n'+
  two.replace('12/24/2026 21:35:55.000','12/24/2026 21:35:01.000+8  '+heal+'\n'+
  '12/24/2026 21:35:02.000+8  SPELL_DAMAGE,'+totem+'Creature-9,"怪物",0,0,2,"火球",4,500,500,0\n12/24/2026 21:35:55.000'))
 await watch.poll()
 const [p]=book().raids[0].pulls
 const replay=JSON.parse(gunzipSync(db.prepare('SELECT data FROM replays WHERE key=?').get(p.key).data))
 assert.equal(p.includesPets,true)
 assert.equal(p.players[0].actual,Math.round(500*100000/p.duration)/100)
 assert.deepEqual(replay.players[0].output.map(e=>[e[2],e[6]]),[[85,'图腾'],[500,'图腾']])
})
test('自动关联指定活动，保留简称和已有记录，停止后不导入，重新开启跳过已结束场次',async t=>{
 const raid={id:'manual',date:'2026-12-24',name:'周四团',members:['测试甲'],rows:[]}
 const {watch,dir,file,book}=await fixture(t,[raid])
 const settings={enabled:true,dir,target:'manual'}
 await assert.rejects(watch.configure({...settings,dir:'relative'}))
 await assert.rejects(watch.configure({...settings,target:'missing'}))
 await watch.configure(settings)
 await writeFile(file,zone+one+two)
 await watch.poll()
 assert.equal(watch.status().error,'')
 assert.equal(book().raids.length,1)
 const saved=book().raids[0]
 assert.equal(saved.pulls.length,2)
 assert.equal(saved.pulls[1].players[0].person,'测试甲')
 assert.deepEqual(saved.members,['测试甲'])
 await watch.configure({enabled:false})
 await appendFile(file,two.replaceAll('21:35','21:40'))
 await watch.poll()
 assert.deepEqual(book().raids[0],saved)
 await watch.configure(settings)
 await appendFile(file,two.replaceAll('21:35','21:50'))
 await watch.poll()
 assert.equal(book().raids[0].pulls.length,3)
})
test('无末尾换行等待稳定再导入，缺少结束和不同首领的结束均不导入',async t=>{
 const {watch,dir,file,book}=await fixture(t)
 await watch.configure({enabled:true,dir})
 await writeFile(file,zone+one.replace('END,1084','END,1085')+two.trimEnd())
 await watch.poll()
 assert.equal(book().raids.length,0)
 await watch.poll()
 assert.equal(watch.status().error,'')
 assert.equal(book().raids[0].pulls.length,1)
 await appendFile(file,'\n')
 await watch.poll()
 assert.equal(watch.status().count,1)
})

test('聊天先写入，击杀后自动归档；过滤材料、普通聊天与未击杀，重启补全清单并保留同名多件',async t=>{
 const {watch,dir,file,book,db}=await fixture(t)
 const chat=join(dir,'WoWChatLog.txt')
 await watch.configure({dir,enabled:true})
 const line='12/24 21:35:57.412  团长获得了物品：唤梦者面甲。\r\n'
 const list='12/24 21:36:55.120  |Hchannel:RAID|h[团队领袖]|h 团长： 1: 唤梦者面甲 (65)\n'
 await writeFile(chat,'12/24 21:20:56.222  团长获得了物品：陨落王国腰带。\n'+
  '12/24 21:35:57.320  [公会] 某人：私密文字不保存\n'+
  '12/24 21:35:57.321  团长获得了物品：山鼠草。\n'+line)
 await watch.poll()
 assert.equal(book().raids.length,0)
 assert.doesNotMatch(db.prepare('select content from combat_watch').get().content,/私密文字/)
 await writeFile(file,zone+one+two)
 await watch.poll()
 const rows=()=>book().raids[0].rows
 assert.equal(rows().length,1)
 const [a]=rows()
 assert.equal(a.itemId,278206)
 assert.equal(a.boss,'奥妮克希亚')
 assert.equal(a.status,'待分配')
 assert.equal(a.person,'')
 assert.match(a.note,/拾取人 团长/)
 const resumed=createCombatWatch(db)
 await appendFile(chat,list+list)
 await resumed.poll()
 assert.equal(rows().length,1)
 assert.equal(rows()[0].id,a.id)
 assert.equal(rows()[0].boss,'奥妮克希亚')
 assert.match(rows()[0].note,/团长清单 #1/)
 await appendFile(chat,list.replace('21:36:55.120','21:35:57.520').replace(' 1:',' 2:'))
 await resumed.poll()
 assert.equal(rows().length,2)
 assert.notEqual(rows()[0].sourceKey,rows()[1].sourceKey)
 assert.equal(resumed.status().lootCount,2)
})
test('聊天分段写入、跨文件轮换与重复导入不覆盖人工分配，停止后不再记录',async t=>{
 const {watch,dir,file,book,db}=await fixture(t)
 const chat=join(dir,'WoWChatLog.txt')
 await writeFile(chat,'12/24 21:35:56.000  团长获得了物品：陨落王国腰带。\n')
 await watch.configure({dir,enabled:true})
 await writeFile(file,zone+two)
 const line=Buffer.from('12/24 21:35:57.100  你获得了物品：|cffa335ee|Hitem:278206:0:0|h[唤梦者面甲]|h|r。\r\n')
 await appendFile(chat,line.subarray(0,line.length-10))
 await watch.poll()
 assert.equal(book().raids[0].rows.length,0)
 await appendFile(chat,line.subarray(line.length-10))
 await watch.poll()
 const b=book()
 assert.equal(b.raids[0].rows.length,1)
 const a=b.raids[0].rows[0]
 assert.equal(a.name,'唤梦者面甲')
 assert.equal(a.itemId,278206)
 a.status='已分配';a.person='测试甲';a.note='团长已确认'
 db.prepare('update book set rev=rev+1,content=?').run(JSON.stringify(b))
 await writeFile(join(dir,'WoWChatLog-2.txt'),line)
 await appendFile(chat,'12/24 21:35:59.000  [团队领袖] 团长： 1: 唤梦者面甲 (65)\n')
 await watch.poll()
 assert.deepEqual(book().raids[0].rows,[a])
 await watch.configure({enabled:false})
 await appendFile(chat,'12/24 21:36:00.000  团长获得了物品：陨落王国腰带。\n')
 await watch.poll()
 assert.deepEqual(book().raids[0].rows,[a])
})
