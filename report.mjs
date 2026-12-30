import {readFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {resultCard} from './public/predict-ui.mjs'
import {quality,gold,stats,validate} from './public/model.mjs'
import {reports,slots} from './public/gear.mjs'
import {cached,image,item,seed} from './wowhead.mjs'

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const sign=n=>(n>0?'+':'')+gold(n)+' G'
const tone=n=>n>0?'gain':n<0?'loss':''
const sum=n=>`<strong class="${tone(n)}">${sign(n)}</strong>`
const combine=(...parts)=>parts.filter(Boolean).map(esc).join(' · ')
const day=r=>r.date+' '+r.name
const stamp=()=>new Date(Date.now()+28800000).toISOString().slice(0,16).replace('T',' ')
const CSS=readFileSync(new URL('./report.css',import.meta.url),'utf8')
const crest=readFileSync(new URL('./public/crest.svg',import.meta.url),'utf8')
const scenery=`<svg class="sky" viewBox="0 0 520 210" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
 <defs><radialGradient id="glow"><stop stop-color="#edb481" stop-opacity=".66"/><stop offset="1" stop-color="#e6a074" stop-opacity="0"/></radialGradient>
 <path id="fir" d="M0 0 -4 13 -2 12 -7 21 -3 19 -10 31 -5 29 -13 42 -1 39 -1 48 1 48 1 39 13 42 5 29 10 31 3 19 7 21 2 12 4 13Z"/></defs>
 <circle cx="382" cy="69" r="143" fill="url(#glow)"/><circle cx="382" cy="69" r="32" fill="#ffe4a5"/>
 ${Array.from({length:46},(_,n)=>`<circle cx="${(n*113+84)%515}" cy="${(n*n*13+21)%113}" r="${n%4===0?1.2:.7}" fill="#fff3d2"/>`).join('')}
 <path fill="#536685" d="M0 190 120 114 177 143 251 81 318 116 334 107 379 133 455 53 500 92 520 79V210H0Z"/>
 <path fill="#9da1ac" d="m251 81 39 21-24-5 7 14-21-15-26 7zm204-28 38 33-25-13 4 11-17-16-8 21-6-9-21 11z"/>
 <path fill="#31465f" d="M0 142 100 111 179 158 209 135 244 146 302 114 345 130 365 128 402 150 491 99 520 120V210H0Z"/>
 <path fill="#192e46" d="M0 175 104 138 244 161 280 145 365 175 457 137 520 143V210H0Z"/>
 <g fill="#102238"><path d="M0 203 201 164 312 191 428 170 520 145V210H0Z"/>
 ${Array.from({length:47},(_,i)=>`<use href="#fir" transform="translate(${520-i*7} ${143+Math.sin(i/13)*39-(i*17%25)}) scale(${.65+(i%5)*.12})"/>`).join('')}</g>
 <g fill="#0c1a2a"><path d="M0 187 205 204 414 189 520 155V210H0Z"/><use href="#fir" transform="translate(502 57) scale(2.8)"/><use href="#fir" transform="translate(466 112) scale(1.9)"/><use href="#fir" transform="translate(450 132) scale(1.3)"/></g></svg>`

export function selectBook(saved,body){
 const demo=!saved.raids.length
 const book=demo?body.demo:saved
 if(demo)validate(book)
 const raids=body.raid===null?book.raids:book.raids.filter(r=>r.id===body.raid)
 if(!raids.length)throw Error('请选择要分享的活动')
 return {guild:book.guild,demo,raids:raids.map(r=>({...r,projections:body.forecast===true?r.projections:[],rows:r.rows.filter(e=>body.money===true||e.kind==='loot')}))}
}

// Only bundle item IDs shown in this report. Never fetch from the recipient's device.
async function assets(ids){
 const data=new Map(),todo=[...ids],deadline=Date.now()+7000
 let styles='',missing=0
 async function worker(){
  while(todo.length){
   const id=todo.shift()
   try{
    let d=await cached(id)
    if(!d&&deadline>Date.now()){
     let timer
     try{d=await Promise.race([item(id),new Promise(resolve=>{timer=setTimeout(resolve,deadline-Date.now())})])}
     finally{clearTimeout(timer)}
    }
    if(!d){missing++;continue}
    data.set(id,d)
    const bytes=await image(id)
    styles+='.gear .it'+id+'{background-image:url("data:image/jpeg;base64,'+bytes.toString('base64')+'")}\n'
   }catch{missing++}
  }
 }
 await Promise.all(Array.from({length:4},worker))
 return {data,styles,missing}
}

export async function renderReport(book,{money=false,changes=false,pdf=false}={}){
 const {guild,raids,demo}=book,multi=raids.length>1
 const rows=raids.flatMap(r=>r.rows.map(e=>({...e,raid:r.name,date:r.date})))
 const people=reports(raids).sort((a,b)=>b.loot-a.loot||b.history.length-a.history.length||b.raids.size-a.raids.size||a.name.localeCompare(b.name,'zh-CN'))
 const drops=rows.filter(e=>e.kind==='loot')
 const flows=rows.filter(e=>e.kind!=='loot'&&e.scope!=='personal')
 const fights=raids.flatMap(r=>(r.fights||[]).map(f=>({...f,raid:r.name,date:r.date})))
 const wins=fights.filter(f=>f.result==='击杀').length
 const t=stats(rows),dates=raids.map(r=>r.date).sort()
 const title=multi?'固定团 · '+raids.length+' 场汇总':raids[0].name
 const labels=new Map()
 for(const d of await Promise.all(seed.map(cached)))if(d)for(const s of [d.name,d.title])labels.set(s,d.id)
 const idFor=e=>e.itemId||labels.get(e.name)
 const ids=new Set(drops.map(idFor).filter(Boolean))
 if(changes)for(const p of people)for(const f of p.snapshots)for(const c of f.changes){
  if(c.id)ids.add(c.id)
  if(c.old)ids.add(c.old)
 }
 const {data,styles,missing}=await assets(ids)
 function gear(id,name,q){
  if(!id&&!name)return '<span>空</span>'
  const d=data.get(id),level=d?.level?'物品等级 '+d.level:''
  const color=d?.quality||quality.indexOf(q)+1
  const head=`<span class="gear"><i class="it${id||0} q${color}">${d?'':'?'}</i><span><b class="q${color}">${esc(d?.name||name||'物品 #'+id)}</b><small>${combine(level,id?'#'+id:'未关联物品')}</small></span></span>`
  if(!d||pdf)return head

  return `<details class="stats"><summary>${head}</summary>${attributes(d)}</details>`
 }
 function attributes(d){
  return `<div class="attributes">${d.desc.map(s=>`<div class="${/^(装备|使用|命中率)/.test(s)?'gain':''}">${esc(s)}</div>`).join('')}</div>`
 }
 const label=e=>combine(multi&&e.date,multi&&e.raid,e.time)
 const heading=(id,name,info)=>`<h2 id="${id}">${name}<small>${info}</small></h2>`
 const empty=msg=>`<p class="empty">${msg}</p>`
 const member=p=>{
  const delta=p.in-p.out
  const history=p.history.map(e=>`<div class="entry"><div>${esc(e.name)}<small>${label(e)}</small></div>${e.kind==='loot'?'<b>× '+e.qty+'</b>':sum(e.kind==='in'?e.amount:-e.amount)}</div>`).join('')
  const swaps=changes?p.snapshots.filter(f=>f.changes.length).map(f=>`<div class="swap"><small>${combine(multi&&f.raid,f.boss,f.stamp)}</small>
   ${f.changes.map(c=>`<div class="pair"><b>${slots[c.i]}</b>${gear(c.old)}<span>→</span>${gear(c.id)}</div>`).join('')}</div>`).join(''):''
  const info=`<div class="member"><div><b>${esc(p.name)}</b><small>${combine(multi&&p.raids.size+' 场',p.loot+' 件',changes&&p.snapshots.length&&p.changes+' 处换装')}</small></div>
   ${money?`<div>${sum(delta)}<small>收 ${gold(p.in)} · 支 ${gold(p.out)}</small></div>`:''}</div>`
  return history||swaps?`<details class="person" ${pdf?'open':''}><summary>${info}</summary><div class="inside">${history}${swaps}</div></details>`:`<div class="plain">${info}</div>`
 }
 const metrics=[[t.loot,'掉落件数','gold'],...(money?[[gold(t.in),'公会收入 · G','gain'],[gold(t.out),'公会支出 · G','loss'],[gold(t.net),'公会结余 · G',tone(t.net)]]:[[t.pending,'待分配',''],[people.length,'参团人数',''],[wins,'击杀次数','gain']])]
 const projections=raids.flatMap(r=>(r.projections||[]).map(p=>({...p,activity:day(r)})))
 const sections=[...projections.length?[['predict','预测']]:[],['loot','掉落'],['players','团员'],...(money?[['money','公会流水']]:[]),['fights','战斗']]
 const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
 <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
 <title>${esc(guild)} · ${esc(title)} · MCL 战报</title><style>${CSS}\n${styles}</style></head>
 <body id="top"><main>
 <div class="brand">${crest}<b>MCL 战报</b><span>${demo?'演示数据 · ':''}${stamp()} 生成</span></div>
 <header>${scenery}<div><b>${esc(guild)}</b><h1>${esc(title)}</h1><p>${dates[0]}${dates[0]!==dates.at(-1)?' 至 '+dates.at(-1):''} · ${people.length} 人参团</p>
 <p>${fights.length?wins+' 次击杀 / '+fights.length+' 次战斗':'未记录战斗'} · ${t.pending} 件待分配</p></div></header>
 <div class="metrics">${metrics.map(([v,k,c])=>`<div><small>${k}</small><strong class="${c}">${v}</strong></div>`).join('')}</div>
 <nav>${sections.map(([id,name])=>`<a href="#${id}">${name}</a>`).join('')}<a href="#top" aria-label="回到顶部">↑</a></nav>
 ${projections.length?`<section class="predictions">${heading('predict','下次战斗预测','按实战 DPS 增量排名')}${projections.map(p=>(multi?'<p class="hint">'+esc(p.activity)+'</p>':'')+resultCard(p,esc)).join('')}<p class="hint">本地 Forever 按单目标、相同天赋和循环各模拟 800 次，新装无附魔。预设装备不代表本人配装。网页结果由记录员录入。</p></section>`:''}
 ${multi?`<section>${heading('raids','活动记录',raids.length+' 场')}${raids.map(r=>`<div class="entry"><b>${esc(day(r))}</b><span>${stats(r.rows).loot} 件</span></div>`).join('')}</section>`:''}
 <section>${heading('loot','装备掉落',t.loot+' 件'+(!pdf&&data.size?' · 点装备看属性':''))}
 ${drops.map(e=>`<div class="drop"><div>${gear(idFor(e),e.name,e.quality)}<small>${combine(e.boss||'未记录首领',multi&&e.date,multi&&e.raid,e.time)}</small></div><div><b>${esc(e.status==='已分配'?e.person:e.status)}</b><small>${esc(e.quality)} × ${e.qty}</small></div></div>`).join('')||empty('暂无掉落记录')}</section>
 <section>${heading('players','团员明细',people.length+' 人'+(money?' · 个人净收入 / G':''))}
 ${people.map(member).join('')||empty('暂无团员记录')}
 ${changes&&fights.length?'<p class="hint">换装对比选定范围内相邻的战斗快照，首次快照作为基准。</p>':''}</section>
 ${money?`<section>${heading('money','公会流水',flows.length+' 笔')}
 ${flows.map(e=>`<div class="entry"><div><b>${esc(e.name)}</b><small>${combine(e.person,e.scope==='both'?'公会往来':'仅公会',multi&&e.date,multi&&e.raid,e.time)}</small></div>${sum(e.kind==='in'?e.amount:-e.amount)}</div>`).join('')||empty('暂无公会收支')}
 <p class="hint">公会与成员往来按双方各自的收支方向展示。个人流水不计入公会结余。</p></section>`:''}
 <section>${heading('fights','首领战斗',wins+' 次击杀')}
 ${fights.map(f=>`<div class="entry"><div><b>${esc(f.boss)}</b><small>${combine(multi&&f.date,multi&&f.raid,f.stamp,f.people.length+' 人有快照')}</small></div><b class="${f.result==='击杀'?'gain':''}">${esc(f.result)}</b></div>`).join('')||empty('暂无战斗日志')}</section>
 ${pdf&&data.size?`<section>${heading('items','装备属性','Wowhead · 无限服')}${[...ids].filter(id=>data.has(id)).map(id=>`<article>${gear(id)}${attributes(data.get(id))}</article>`).join('')}</section>`:''}
 <footer>MCL(micombatlog) · 团内分享 · 离线快照${data.size?'<br>装备资料来自 Wowhead · 无限服':''}${missing?'<br>'+missing+' 件物品资料或图标未缓存':''}</footer>
 </main></body></html>`
 return {html,missing}
}

let printing=false
export async function printReport(html){
 if(printing)throw Error('另一份 PDF 正在生成，请稍后重试')
 const paths=[process.env.CHROME_PATH]
 for(const dir of [process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.LOCALAPPDATA].filter(Boolean))
  for(const name of ['Google/Chrome/Application/chrome.exe','Microsoft/Edge/Application/msedge.exe'])paths.push(join(dir,name))
 const executablePath=paths.find(p=>p&&existsSync(p))
 if(!executablePath)throw Error('电脑未找到 Chrome 或 Edge，请先导出 HTML')
 printing=true
 let browser
 try{
  const {chromium}=await import('playwright-core')
  browser=await chromium.launch({executablePath,headless:true,chromiumSandbox:true})
  const page=await browser.newPage({offline:true,javaScriptEnabled:false})
  await page.setContent(html)
  return await page.pdf({width:'430px',height:'935px',margin:{top:'18px',bottom:'34px',left:'16px',right:'16px'},printBackground:true,displayHeaderFooter:true,headerTemplate:'<span></span>',footerTemplate:'<div style="font-size:10px;width:100%;text-align:center;color:#677489">MCL 战报　·　<span class="pageNumber"></span> / <span class="totalPages"></span></div>'})
 }catch{throw Error('本机浏览器未能生成 PDF，请使用 HTML 版或检查 Chrome / Edge')}
 finally{printing=false;await browser?.close()}
}
