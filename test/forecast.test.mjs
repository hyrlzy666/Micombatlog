import test from 'node:test'
import assert from 'node:assert/strict'
import {forecast,wclData,wclRef,parseScore} from '../public/forecast.mjs'
import {simulate,buildPair,wcl} from '../simulate.mjs'
import {selectBook,renderReport} from '../report.mjs'
const row={person:'甲',actual:1000,before:1000,after:1100,upgrade:'#10→#20',method:'WoWSimsCN · 网页录入'}
const p={source:'WCL',duration:120,team:5000,boss:'测试首领',fixed:20,rows:[row,{...row,person:'乙',actual:200,after:1200}]}
test('预测按绝对提升排序，忽略未变更成员，保留固定时间',()=>{
 const x=forecast(p)
 assert.equal(x.leaders[0].person,'甲')
 assert.equal(Math.round(x.delta),140)
 assert.equal(x.time,20+100*5000/5140)
 assert.equal(forecast({...p,rows:[row,{...row,person:'乙'}]}).leaders.length,2)
 const down=forecast({...p,rows:[{...row,after:750}]})
 assert(down.saved<0&&!down.leaders.length)
 assert.throws(()=>forecast({...p,rows:[row,row]}))
 assert.throws(()=>forecast({...p,team:20}))
 assert.throws(()=>forecast({...p,fixed:120}))
 assert.throws(()=>forecast({...p,rows:[{...row,before:0}]}))
})
test('网页结果和 WCL 报告链接解析',()=>{
 assert.equal(parseScore('DPS 1,033.47 ± 39'),1033.47)
 assert.throws(()=>parseScore('DPS 1019.35 正在模拟'))
 assert.throws(()=>parseScore('DPS 123 DPS 567'))
 assert.equal(wclRef('https://cn.forever.warcraftlogs.com/reports/12345678abcdefgh#fight=11').fight,11)
 assert.throws(()=>wclRef('https://warcraftlogs.com.example.com/reports/12345678abcdefgh'))
})
const report={fights:[{id:8,name:'测试',startTime:12000,endTime:132000,kill:true}],table:{data:{entries:[{id:5,name:'甲',total:120000}]}},events:{data:[{sourceID:5,gear:[{slot:15,id:17075,permanentEnchant:1900}]}]}}
test('模拟 OAuth 与 WCL 查询，只允许完整击杀',async()=>{
 const calls=[]
 const data=await wcl({client:'fixture',secret:'private',code:'12345678abcdefgh',fight:8},async(url,init)=>{
  calls.push([url,init])
  return {ok:true,json:async()=>calls.length===1?{access_token:'mock'}:{data:{reportData:{report}}}}
 })
 assert.equal(data.duration,120);assert.equal(data.team,1000)
 assert.equal(calls[1][1].headers.Authorization,'Bearer mock')
 assert(!JSON.stringify(data).includes('private'))
 assert.deepEqual(data.players[0].gear[15],[17075,0,1900])
 assert.throws(()=>wclData({...report,fights:[{...report.fights[0],kill:false}]}))
})
test('WoWSims Forever 真机新旧配装模拟，防止错位和重复',async()=>{
 const opts={spec:'fire',duration:90,items:[{id:17078}],usePreset:true}
 const pair=buildPair(opts)
 assert.equal(pair.after.raid.parties[0].players[0].equipment.items[3].id,17078)
 assert.deepEqual(pair.before.simOptions,pair.after.simOptions)
 assert.throws(()=>buildPair({...opts,items:[{id:18813}]}))
 assert.throws(()=>buildPair({...opts,items:[{id:17078},{id:17078}]}))
 assert.throws(()=>buildPair({...opts,usePreset:false}))
 const r=await simulate(opts)
 assert(r.before>0&&r.after>0&&r.uncertainty>0&&r.before!==r.after)
})
test('战报可隐藏预测，未隐藏时显示排名',async()=>{
 const b={guild:'团',raids:[{id:'r',name:'团本',date:'2026-12-24',members:[],rows:[],projections:[p]}]}
 for(const show of [true,false]){
  const result=await renderReport(selectBook(b,{raid:'r',forecast:show}))
  assert.equal(result.html.includes('预计提升最大　甲'),show)
  assert.equal(result.html.includes('WoWSimsCN · 网页录入'),show)
 }
})

