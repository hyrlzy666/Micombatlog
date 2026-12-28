import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {readFileSync,existsSync} from 'node:fs'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {specs,wclData} from './public/forecast.mjs'
const dir=fileURLToPath(new URL('./tools/forever/',import.meta.url))
const cli=join(dir,'wowsimcli.exe')
const read=name=>JSON.parse(readFileSync(join(dir,name+'.json'),'utf8'))
const db=read('gear'),profiles=read('profiles')
const rawSlot=[0,1,2,14,4,8,9,5,6,7,10,11,12,13,15,16,17]
const types=[1,2,3,4,5,6,7,8,9,10,11,11,12,12,13,13,14]
const classes={ClassWarrior:[1,4],ClassPaladin:[2,4],ClassHunter:[3,3],ClassRogue:[4,2],ClassPriest:[5,1],ClassShaman:[7,3],ClassMage:[8,1],ClassWarlock:[9,1],ClassDruid:[11,2]}
const valid=n=>Number.isSafeInteger(n)&&n>0&&n<=9999999
export function buildPair({spec,gear,usePreset,items,duration,talents}){
 if(!Object.hasOwn(specs,spec)||!Number.isFinite(duration)||duration<5||duration>1800)throw Error('选择专精并输入 5 至 1800 秒的战斗时长')
 if(!Array.isArray(items)||!items.length||items.length>17)throw Error('请选择本次要换上的装备')
 const before=structuredClone(profiles[spec]),p=before.raid.parties[0].players[0]
 before.encounter.duration=duration
 if(talents){
  if(typeof talents!=='string'||!/^([0-5]{0,32}-){0,2}[0-5]{0,32}$/.test(talents))throw Error('天赋串格式错误')
  p.talentsString=talents
 }
 if(!usePreset){
  if(!Array.isArray(gear)||gear.length<17||gear.filter(g=>g?.[0]).length<10)throw Error('基准装备不完整，请选战斗快照或明确选择专精预设')
  p.equipment.items=rawSlot.map((idx,i)=>{
   const [id,,enchant]=gear[idx]||[]
   if(!id)return {}
   if(!valid(id)||db[id]?.[0]!==types[i])throw Error('旧装备 #'+id+' 未收录或栏位不符，请改用网页对比')
   return {id,...valid(enchant)?{enchant}:{}}
  })
 }
 const after=structuredClone(before),old=p.equipment.items,next=after.raid.parties[0].players[0].equipment.items
 const [cls,armor]=classes[p.class],changed=new Set(),labels=[]
 for(const {id,slot} of items){
  if(!valid(id)||!db[id])throw Error('模拟器未收录物品 #'+id)
  const [type,hand,unique,material,allowed]=db[id]
  if(material>armor||allowed.length&&!allowed.includes(cls))throw Error('物品 #'+id+' 与所选职业不匹配')
  const choices=types.flatMap((v,i)=>v===type?[i]:[])
  let i=choices.length===1?choices[0]:rawSlot.indexOf(slot)
  if(!choices.includes(i)||type===13&&(hand===3&&i!==15||[1,4].includes(hand)&&i!==14))throw Error('请为 #'+id+' 指定正确的戒指、饰品或武器栏位')
  if(changed.has(i))throw Error('多件装备占用同一栏位，请分开比较')
  if(old[i]?.id===id)throw Error('基准已经装备 #'+id)
  changed.add(i)
  next[i]={id}
  if(hand===4){
   if(changed.has(15))throw Error('双手武器不能同时使用副手')
   changed.add(15);next[15]={}
  }
  labels.push((old[i]?.id?'#'+old[i].id:'空')+'→#'+id)
 }
 if(db[next[14]?.id]?.[1]===4&&next[15]?.id)throw Error('双手武器与副手冲突')
 const used=new Set()
 for(const g of next){
  if(g.id&&db[g.id]?.[2]&&used.has(g.id))throw Error('存在重复的唯一装备')
  used.add(g.id)
 }
 return {before,after,upgrade:labels.join('、')}
}
async function run(req,path){
 const file=join(path,'scenario.json')
 await writeFile(file,JSON.stringify(req))
 const {stdout}=await promisify(execFile)(cli,['sim','--infile',file],{timeout:45000,maxBuffer:12*1024*1024,windowsHide:true,cwd:path,
  env:{SystemRoot:process.env.SystemRoot,TEMP:path,TMP:path,SENTRY_DSN:'',DO_NOT_TRACK:'1',GOMAXPROCS:'4'}})
 const result=JSON.parse(stdout),dps=result.raidMetrics?.dps
 if(result.error||!Number.isFinite(dps?.avg)||!(dps.avg>0))throw Error('无有效结果')
 return dps
}
let running=false
export async function simulate(body){
 if(!existsSync(cli))throw Error('未找到本地 WoWSims Forever，请使用网页跑分')
 if(running)throw Error('当前正在模拟，请稍后重试')
 const {before,after,upgrade}=buildPair(body)
 if(upgrade.length>80)throw Error('换装过多，请按实际组合核对')
 running=true
 let path
 try{
  path=await mkdtemp(join(tmpdir(),'raid-sim-'))
  const a=await run(before,path),b=await run(after,path)
  const uncertainty=1.96*Math.hypot(a.stdev/a.avg,b.stdev/b.avg)/Math.sqrt(before.simOptions.iterations)
  return {before:a.avg,after:b.avg,upgrade,uncertainty,method:'Forever 1.0.136 · '+specs[body.spec]+' · '+(body.usePreset?'预设装备':body.origin==='WCL'?'WCL 配装':'日志配装')+(body.talents?' · '+(['日志','WCL'].includes(body.talentSource)?body.talentSource:'自填')+'天赋':' · 预设天赋')}
 }catch{throw Error('跑分未完成，请核对装备、天赋和专精，或改用 WoWSimsCN 网页结果')}
 finally{running=false;if(path)await rm(path,{recursive:true,force:true})}
}

const host='https://www.warcraftlogs.com'
export async function wcl(body,request=fetch){
 const {code,fight}=body
 if(!/^[A-Za-z0-9]{16}$/.test(code)||fight!==undefined&&(!Number.isInteger(fight)||fight<=0))throw Error('请核对 WCL 链接和战斗编号')
 const client=body.client||process.env.WCL_CLIENT_ID,secret=body.secret||process.env.WCL_CLIENT_SECRET
 if(!client||!secret)throw Error('请在本机填写 WCL API 客户端凭据，或使用粘贴数据')
 async function post(path,headers,data){
  const res=await request(host+path,{method:'POST',headers,body:data,redirect:'error',signal:AbortSignal.timeout(20000)})
  if(!res.ok)throw Error('WCL 请求失败（'+res.status+'），请核对授权、报告可见性和访问额度')
  return res.json()
 }
 const token=await post('/oauth/token',{Authorization:'Basic '+Buffer.from(client+':'+secret).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},'grant_type=client_credentials')
 if(!token.access_token)throw Error('WCL 授权失败')
 const query=`query Forecast($code:String!${fight?', $ids:[Int]!':''}){reportData{report(code:$code){
   fights${fight?'(fightIDs:$ids)':''}{id name kill startTime endTime}
   ${fight?'table(dataType:DamageDone, fightIDs:$ids) events(dataType:CombatantInfo, fightIDs:$ids, limit:200){data}':''}
 }}}`
 const response=await post('/api/v2/client',{Authorization:'Bearer '+token.access_token,'Content-Type':'application/json'},JSON.stringify({query,variables:{code,ids:fight?[fight]:undefined}}))
 const report=response.data?.reportData?.report
 if(!report?.fights||response.errors?.length)throw Error('无法读取 WCL 数据，请确认是公开报告且具有战斗详情')
 if(!fight)return {fights:report.fights.filter(f=>f.kill===true&&f.endTime>f.startTime)}
 return wclData(report,fight)
}

