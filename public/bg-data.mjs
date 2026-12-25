import {quality} from './model.mjs'

// WoW SavedVariables is a sequence of assignments. Accept only its literal subset.
export const maxBGSize=16*1024*1024
function variables(s){
 if(s.length>maxBGSize)throw Error('存档超过 16 MB')
 let i=0,left=800000
 const word=/[A-Za-z_]\w*/y,number=/-?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?/y,space=/(?:\s+|--[^\r\n]*)+/y
 function fail(){throw Error('存档格式不支持或不完整（位置 '+i+'），请选择 SavedVariables 中的 BGNext.lua')}
 function take(re){re.lastIndex=i;const m=re.exec(s);if(m)i=re.lastIndex;return m?.[0]}
 function peek(){take(space);return s[i]}
 function need(ch){if(peek()!==ch)fail();i++}
 function literal(depth){
  if(depth>60||--left<0)fail()
  const ch=peek()
  if(ch==='"'||ch==="'"){
   let result='',start=++i
   while(i<s.length){
    if(s[i]===ch){result+=s.slice(start,i++);return result}
    if(s[i++]!=='\\')continue
    result+=s.slice(start,i-1)
    const d=take(/\d{1,3}/y)
    if(d)result+=String.fromCharCode(+d)
    else{const c=s[i++];result+=({n:'\n',r:'\r',t:'\t',b:'\b',f:'\f',v:'\v'})[c]??c}
    start=i
   }
   fail()
  }
  if(ch==='{'){
   i++
   const out=Object.create(null)
   let next=1
   while(peek()!=='}'){
    let key
    if(s[i]==='['){
     i++;key=literal(depth+1)
     if(typeof key!=='string'&&typeof key!=='number')fail()
     need(']');need('=')
    }else{
     const start=i,w=take(word)
     if(w&&peek()==='='){i++;key=w}else{i=start;key=next++}
    }
    out[key]=literal(depth+1)
    if(peek()===','||s[i]===';')i++
    else if(s[i]!=='}')fail()
   }
   i++
   return out
  }
  const n=take(number)
  if(n&&Number.isFinite(+n))return +n
  const w=take(word)
  if(w==='true'||w==='false')return w==='true'
  if(w==='nil')return null
  fail()
 }
 let result
 while(peek()){
  const name=take(word)
  if(!name)fail()
  need('=')
  const value=literal(0)
  if(name==='BiaoGe')result=value
  if(peek()===';')i++
 }
 if(!result||typeof result!=='object')throw Error('找不到 BiaoGe 表，请选择插件存档')
 return result
}

const raids={
 ONYforever:['奥妮克希亚的巢穴','奥妮克希亚'],
 UBRSforever:['黑石塔上层','烈焰卫士艾博希尔','索拉卡·火冠','杰德','古拉鲁克','盖斯','大酋长雷德·黑手','比斯巨兽','达基萨斯将军','瓦塔拉克公爵'],
 BDforever:['深穴','寒嚎','长者纠爪','恐网者卡利斯','悲伤之井','阿梅斯拉克斯','德利纳尔·歌木','拉弗斯与达莉莎','索尼娅·暗影之谷','翁布里诺斯（暂译）'],
 HSforever:['海加尔峰','班达拉尔','腐朽古树','迷时军团','希尔维斯翠丝·暮歌','老暮暗潜伏者','深渊者加拉里斯','鬼影缠身的卡斯里斯','阿娜拉·寒风','长者敏德雷尔','追踪者静风','荆棘议会','缚梦者尼苏斯','荒野之王']
}
const list=o=>o&&typeof o==='object'?Object.values(o):[]
const str=s=>typeof s==='string'?s.replace(/\|c[\da-f]{8}|\|r/gi,'').trim().slice(0,80):''
const id=n=>Number.isInteger(n)&&n>0&&n<=9999999?n:0
const stamp=n=>Number.isInteger(n)&&n>=1e9&&n<1e10?n:0
const date=n=>n?new Date((n+8*3600)*1000).toISOString().slice(0,19).replace('T',' '):''
const colors=['ffffffff','ff1eff00','ff0070dd','ffa335ee','ffff8000']
const key=(...parts)=>JSON.stringify(['BG',...parts])
function tradeItems(o){
 return list(o).filter(a=>id(a?.itemId)).map(a=>'#'+a.itemId+'×'+(id(a.quantity)||1)).slice(0,6).join('、')
}
export function parseBG(s){
 const root=variables(s),settle=root.BGNext?.currentSettlement
 const active=str(settle?.sourceFb)||str(settle?.raidId).split('@')[0]
 const result=[]
 for(const [fb,labels] of Object.entries(raids)){
  const table=root[fb],roster=table?.raidRoster
  const members=[...new Set(list(roster?.roster).map(str).filter(Boolean))]
  const realm=str(roster?.realm),rows=[],warnings=[]
  const matches=active===fb&&(!realm||!settle.sourceRealm||settle.sourceRealm===realm)
  if(active===fb&&!matches)warnings.push('服务器不符，已跳过结算交易')
  const trades=matches?list(settle.trades).filter(t=>t?.completed===true&&['pending','complete'].includes(t.status)&&str(t.player)):[]
  const returns=matches?list(settle.returns):[]
  if(trades.length>1500||returns.length>1500||members.length>200)throw Error('本场数据过多，请核实存档内容')
  const bosses=labels.slice(0,fb==='BDforever'&&table?.billLayoutVersion!==2?9:labels.length)
  bosses.push('杂项')
  for(let b=1;b<bosses.length;b++){
   const boss=table?.['boss'+b]
   if(!boss||typeof boss!=='object')continue
   const slots=new Set(Object.keys(boss).map(k=>/^(?:zhuangbei|loot)([1-9]\d*)$/.exec(k)?.[1]).filter(Boolean))
   for(const slot of slots){
    const link=typeof boss['zhuangbei'+slot]==='string'?boss['zhuangbei'+slot]:''
    const logs=list(boss['loot'+slot]).filter(l=>l&&typeof l==='object')
    const itemId=id(Number(link.match(/item:(\d+)/)?.[1]))||id(logs[0]?.itemID)
    if(!itemId)continue
    if(logs.some(l=>l.itemID&&l.itemID!==itemId)){warnings.push(bosses[b]+' 第 '+slot+' 行物品不一致，已跳过');continue}
    const qty=Number(link.match(/[x×]\s*(\d+)\s*$/i)?.[1])||logs.reduce((n,l)=>n+(id(l.count)||1),0)||1
    if(qty>9999){warnings.push('物品 #'+itemId+' 数量异常，已跳过');continue}
    const buyer=str(boss['maijia'+slot]),price=boss['jine'+slot],debt=boss['qiankuan'+slot]
    const pickers=[...new Set(logs.map(l=>str(l.player)).filter(Boolean))].join('、')
    const when=stamp(logs[0]?.time)
    const returned=returns.some(t=>t?.status==='pending'&&(t.itemId===itemId||t.boss===b&&t.slot===Number(slot)))
    const note=['拾取人 '+(pickers||'未知'),buyer&&'买家 '+buyer,Number(price)>0&&'标价 '+Number(price)+' G',Number(debt)>0&&'欠款 '+Number(debt)+' G',returned&&'退回待核对'].filter(Boolean).join(' · ')
    const name=str(link.match(/\|h\[([^\]]+)\]/)?.[1])||'物品 #'+itemId
    rows.push({kind:'loot',name,itemId,qty,boss:bosses[b],buyer,when,note,review:returned||!logs.length,
     quality:quality[colors.indexOf(link.match(/\|c([\da-f]{8})/i)?.[1].toLowerCase())]||'普通',
     sourceKey:key(fb,'loot',b,slot,itemId,when||stamp(roster?.time)||'undated')})
   }
  }
  if(rows.length>1500)throw Error('掉落条目过多，请核实存档内容')
  for(const row of rows){
   const outgoing=trades.filter(t=>list(t.myItems).some(it=>it?.itemId===row.itemId))
   if(outgoing.length)row.note+=' · 交给 '+outgoing.map(t=>str(t.player)).join('、')
   if(!row.review&&row.when&&row.qty===1&&row.buyer&&outgoing.length===1&&outgoing[0].status==='complete'&&
      str(outgoing[0].player)===row.buyer&&rows.filter(e=>e.itemId===row.itemId).length===1&&stamp(outgoing[0].time)>=row.when)row.person=row.buyer
  }
  const seen=new Map()
  for(const t of trades){
   const person=str(t.player),when=stamp(t.time),sent=tradeItems(t.myItems),received=tradeItems(t.theirItems)
   const ident=key(fb,when,person,Number(t.myGold)||0,Number(t.theirGold)||0,sent,received)
   const seq=(seen.get(ident)||0)+1
   seen.set(ident,seq)
   const note=[sent&&'交出 '+sent,received&&'收到 '+received,t.status==='pending'&&'插件待核对'].filter(Boolean).join(' · ')
   for(const [kind,g] of [['in',t.theirGold],['out',t.myGold]]){
    if(!Number.isSafeInteger(g)||g<=0||!Number.isSafeInteger(g*10000))continue
    rows.push({kind,amount:g*10000,person,when,note,review:t.status==='pending'||!when||!members.includes(person),
     name:kind==='in'?'团员交易收款':'团员交易付款',scope:'both',sourceKey:key(ident,seq,kind)})
   }
  }
  if(!rows.length&&!members.length&&!warnings.length)continue
  if(rows.length>1500||members.length>200)throw Error('本场数据过多，请核实存档内容')
  for(const e of rows)e.stamp=date(e.when)
  const latest=Math.max(stamp(roster?.time),...rows.map(e=>e.when))
  result.push({fb,name:labels[0],realm,members,rows,warnings,date:date(latest).slice(0,10)})
 }
 if(!result.length)throw Error('未找到无限服当前团本的掉落、名单或交易。请确认插件已记账并保存。')
 return result.sort((a,b)=>b.date.localeCompare(a.date))
}

export function bgRecord(row,person,uid,known){
 const {when,stamp,buyer,review,...fields}=row
 const entry={...fields,id:uid(),time:stamp.slice(11),file:'',at:0,person,note:('插件存档 '+stamp+' · '+row.note).slice(0,300)}
 if(row.kind==='loot'){
  entry.status=person?'已分配':'待分配'
  entry.quality=quality[known?.quality-1]||row.quality
  if(known?.name)entry.name=known.name
 }
 return entry
}
