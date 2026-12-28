import {copper,gold} from './model.mjs'

// Chat prints "character realm", while combat records may add "-普通-CN".
const normalized=name=>name.trim().replace(/\s+/g,'-').replace(/-[^-]+-(CN|TW|US|EU|KR)$/i,'').toLowerCase()
export function matchMember(raw,members){
 const key=normalized(raw)
 const matches=members.filter(m=>normalized(m)===key||(!key.includes('-')&&normalized(m).split('-')[0]===key))
 return matches.length===1?matches[0]:''
}
function price(s){
 if(!/^(?:\d+|\d{1,3}(?:[,，]\d{3})+)(?:\.\d{1,4})?$/.test(s))return
 try{return copper(s)}catch{}
}
const day=86400000
function events(text,pulls){
 const start=pulls[0].start,last=pulls.at(-1),end=last.start+last.duration+45*60000
 const result=[]
 for(const [idx,line] of text.split(/\r?\n/).entries()){
  if(line.length>8192||!/\[团队(?:领袖|通知)\]/.test(line))continue
  const plain=line.replace(/\|c[\da-f]{8}|\|r|\|H(?:item|player|channel):[^|]+\|h|\|h|\{rt\d+\}/gi,'')
  const m=plain.match(/^\uFEFF?(\d\d?)\/(\d\d?)(?:\/(\d{2,4}))?\s+(\d\d?:\d\d:\d\d)(?:\.(\d+))?(?:[+-]\d+(?::?\d\d)?)?\s+\[团队(?:领袖|通知)\]\s*([^:：]{1,100})[:：]\s*(.+)$/)
  if(!m)continue
  let year=m[3]?+m[3]+(+m[3]<100?2000:0):new Date(start).getUTCFullYear()
  const stamp=()=>Date.UTC(year,+m[1]-1,+m[2],...m[4].split(':').map(Number),Number((m[5]||'').padEnd(3,'0').slice(0,3)))
  let at=stamp()
  if(!m[3]&&at<start-day){year++;at=stamp()}
  if(at<start||at>end)continue
  result.push({at,time:m[4],line:idx+1,sender:m[6].trim(),msg:m[7].trim().replace(/\[([^\]]+)\]/g,'$1')})
 }
 return result.sort((a,b)=>a.at-b.at)
}
const signature=o=>JSON.stringify([o.person,o.amount,o.bundle||false])
const describe=o=>o.bundle?o.person+' · 打包交易':o.amount?o.person+' · '+gold(o.amount)+' G':'流拍'
export function describeOption(o){
 return o.source+' · '+describe(o)
}

// Restrict receipts to a leader's bill containing drops from this raid.
// A repeated broadcast is a snapshot, never another payment.
export function auctionPlan(text,pulls,loot,members,raid={}){
 if(!pulls.length||!text||!loot.length)return []
 const byName=new Map(),facts=new Map(),bills=[]
 for(const row of loot){
  const start=Number(row.sourceKey.split('/')[1])
  let at=Math.floor(start/day)*day+Date.parse('1970-01-01T'+row.time.padStart(8,'0')+'Z')
  if(at<start-1500)at+=day
  if(!byName.has(row.name))byName.set(row.name,[])
  byName.get(row.name).push({row,at})
 }
 const names=[...byName.keys()].sort((a,b)=>b.length-a.length)
 let bill
 for(const e of events(text,pulls)){
  const {msg,sender,at,time,line}=e
  if(/通报账单/.test(msg)){
   bill={sender,at,time,line,section:'in',keys:new Set(),expenses:[]}
   bills.push(bill);continue
  }
  const announcement=msg.match(/^(拍卖成功|流拍)\s*[:：]?\s*(.+)$/)
  if(bill&&(at-bill.at>120000||/感谢使用/.test(msg)))bill=null
  const receipt=bill&&bill.sender===sender
  if(receipt){
   const heading=msg.replace(/[\s<>＜＞]/g,'')
   if(['收入','支出','总览','工资'].includes(heading)){
    bill.section=heading==='收入'?'in':heading==='支出'?'out':'summary';continue
   }
   const n=msg.match(/^(分钱人数|人均工资|总收入)[:：]\s*([\d,，.]+)/)
   if(n){
    if(n[1]==='分钱人数')bill.count=Number(n[2])
    else if(n[1]==='人均工资')bill.wage=price(n[2])
    else bill.total=price(n[2])
    continue
   }
   if(!announcement&&bill.section==='out'){
    const expense=msg.match(/^(\S{1,40})\s+(.{1,80}?)\s+([\d,，.]+)\s*[Gg金]?$/)
    if(expense&&price(expense[3]))bill.expenses.push({name:expense[1],person:expense[2],amount:price(expense[3]),time,line})
    continue
   }
  }
  if(!announcement&&(!receipt||bill.section!=='in'))continue
  const body=announcement?announcement[2]:msg
  const name=names.find(n=>body===n||body.startsWith(n+' '))
  if(!name)continue
  const targets=byName.get(name).filter(d=>d.at<=at+1500)
  if(!targets.length)continue
  const pass=announcement?.[1]==='流拍'
  const match=body.slice(name.length).trim().match(/^(.{1,80}?)\s+(打包交易|[\d,，.]+)\s*(?:[Gg金]|金币)?$/)
  const bundle=match?.[2]==='打包交易',amount=price(match?.[2])
  if(!pass&&(!match||(!bundle&&!amount)))continue
  const isBill=receipt&&(!announcement||/^流拍[:：]/.test(msg))
  const raw=pass?'':match[1].trim()
  const person=raw&&matchMember(raw,members)
  const option={time,line,source:isBill?'账单':'公告',person:person||raw,amount:amount||0,bundle,unknown:!!raw&&!person}
  for(const {row} of targets){
   const key=row.sourceKey
   if(isBill)bill.keys.add(key)
   if(!facts.has(key))facts.set(key,{name,options:[],detail:[row.boss,row.time,row.note.match(/#\d+/)?.[0]].filter(Boolean).join(' · ')})
   const item=facts.get(key)
   if(targets.length>1)item.ambiguous=true
   // A later successful re-auction supersedes earlier failed attempts.
   if(amount&&!isBill)item.options=item.options.filter(o=>o.amount||o.bundle||o.source==='账单')
   const old=item.options.find(o=>signature(o)===signature(option))
   if(!old)item.options.push(option)
   else if(isBill)old.receipt=line
  }
 }
 const cases=[]
 const old=new Map((raid.settlements||[]).map(s=>[s.key,s]))
 const rows=raid.rows||[]
 function add(c){
  const prev=old.get(c.key)
  if(prev?.done){
   if(c.count||c.expense||c.options.every(o=>prev.options.some(x=>signature(x)===signature(o))))return
   c.reason='补录出现新结果，确认后会更新原分配及对应拍卖流水'
   c.recheck=true
  }
  if(prev){
   for(const o of prev.options)if(!c.options.some(x=>signature(x)===signature(o)))c.options.push(o)
   c.reason=prev.done?c.reason:prev.reason||c.reason
  }
  cases.push(c)
 }
 for(const [key,{name,options,ambiguous,detail}] of facts){
  const existing=rows.find(e=>e.sourceKey===key)
  const issues=[]
  if(ambiguous)issues.push('同名多件，核对编号 · '+detail)
  if(options.length>1)issues.push('得主、价格或流拍记录不一致')
  if(options.some(o=>o.bundle))issues.push('打包交易，核对合计')
  if(options.some(o=>o.unknown))issues.push('未唯一匹配团员')
  if(existing&&(existing.status!=='待分配'||existing.person))issues.push('已有分配记录 · '+(existing.person||existing.status))
  if(rows.some(e=>e.kind==='in'&&(e.name.includes(name)||options.some(o=>o.amount===e.amount&&o.person===e.person))))issues.push('已有相似流水，防止重复')
  add({key,name,options,reason:issues.join('，')})
 }
 const last=bills.filter(b=>b.keys.size).at(-1)
 if(last){
  const {count,wage,time,line,total}=last
  const anchor=Math.min(...[...last.keys].map(k=>+k.split('/')[1]))
  if(wage&&Number.isInteger(count)&&count>0&&count<=80){
   const later=loot.some(d=>Number(d.sourceKey.split('/')[1])>last.at)
   const reason=[later?'阶段账单，后续还有掉落':'工资为账单建议值',total?'总收入 '+gold(total)+' G':'',count!==members.length?'人数与名单不符':'','确认名单后计入'].filter(Boolean).join(' · ')
   add({key:'wage/'+anchor,name:'团队工资',count,reason,options:[{amount:wage,time,line,source:'账单',person:''}]})
  }
  for(const [i,o] of last.expenses.entries()){
   const person=matchMember(o.person,members)
   add({key:'expense/'+anchor+'/'+i,name:o.name,expense:true,reason:'核对账单支出及收款人',options:[{...o,person:person||o.person,source:'账单'}]})
  }
 }
 // A bundled line and its aggregate must use the same price basis.
 for(const c of cases){
  const part=c.options.find(o=>o.bundle)
  if(!part)continue
  const related=cases.filter(d=>d.options.some(o=>o.source==='公告'&&o.person===part.person&&o.amount)&&d.options.some(o=>o.source==='账单'&&o.person===part.person))
  if(!related.includes(c)||related.length<2)continue
  const sum=source=>related.reduce((n,d)=>n+d.options.find(o=>o.source===source&&o.person===part.person).amount,0)
  if(sum('公告')!==sum('账单'))continue
  for(const d of related){
   d.group=c.key
   d.reason='同一笔打包交易 · 合计 '+gold(sum('账单'))+' G，联动选择'+(d.recheck?' · 确认将更新原流水':'')
  }
 }
 return cases.sort((a,b)=>Number(!!b.reason)-Number(!!a.reason))
}

export function applySettlement(raid,cases,decisions,uid,aliases=new Map()){
 if(!cases.length)return
 raid.settlements||=[]
 const canonical=p=>aliases.get(p)||p
 for(const c of cases){
  const {key,name}=c
  if(c.group&&cases.some(d=>d.group===c.group&&decisions.get(key)?.source!==decisions.get(d.key)?.source))throw Error('请统一打包交易的计价方式')
  const prev=raid.settlements.find(x=>x.key===key)
  if(prev?.done&&!c.recheck)continue
  const loot=raid.rows.find(e=>e.kind==='loot'&&e.sourceKey===key)
  if(!loot&&!c.count&&!c.expense)continue
  const decision=decisions.get(key)
  const entry={...c,options:c.options.map(o=>({...o,person:canonical(o.person)})),done:!!decision}
  delete entry.recheck
  if(!decision&&!entry.reason)entry.reason='已暂缓，等待核对'
  if(prev)Object.assign(prev,entry)
  else raid.settlements.push(entry)
  if(!decision||decision.skip)continue
  const {time,amount,source,bundle}=decision
  const people=c.count?decision.people.map(canonical):[canonical(decision.person)]
  if(c.count&&new Set(people).size!==c.count)throw Error('请核对工资人数')
  if(loot){
   const stored=prev||entry
   delete stored.saleRef
   if(amount&&source!=='手动核对'){
    const ref=JSON.stringify([name,time,decision.line,people[0],amount])
    if(raid.settlements.some(s=>s.key!==key&&s.saleRef===ref))throw Error(name+' · 同一拍卖记录只能匹配一件装备，请核对编号')
    stored.saleRef=ref
   }
   const prior=raid.rows.findIndex(e=>e.sourceKey==='settle/'+key)
   if(prior>=0)raid.rows.splice(prior,1)
   loot.person=people[0]
   loot.status=loot.person?'已分配':'待分配'
   const result=bundle?'打包交易，金额合并计入其他装备':amount?'拍得 '+gold(amount)+' G':'流拍'
   loot.note=(loot.note.replace(/ · (公告|账单|手动核对) (拍得 [\d,.]+ G|流拍|打包交易，金额合并计入其他装备)$/,'')+' · '+source+' '+result).slice(0,300)
  }
  if(!amount)continue
  for(const person of people){
   if(!person||!raid.members.includes(person))throw Error('请核对团员名称 · '+name)
   const sourceKey='settle/'+key+(c.count?'/'+person:'')
   if(raid.rows.some(e=>e.sourceKey===sourceKey))continue
   raid.rows.push({id:uid(),sourceKey,kind:loot?'in':'out',scope:'both',name:loot?'拍卖 · '+name.slice(0,75):name,
    amount,person,time,note:'聊天日志 · '+source+(decision.line?' L'+decision.line:'')+' · 按应收应付记账',file:'',at:0})
  }
 }
}
