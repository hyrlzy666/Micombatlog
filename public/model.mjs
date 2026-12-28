import {validProfile} from './talent.mjs'
import {forecast} from './forecast.mjs'
export const quality=['普通','优秀','精良','史诗','传说']
export const statuses=['已分配','待分配','入库','已分解']
export function validate(book){
  const assert=x=>{if(!x)throw Error('账本格式或记录内容有误，请检查输入')}
  const str=(x,n=80)=>typeof x==='string'&&x.length<=n
  const name=x=>str(x)&&x.trim()
  const ids=new Set()
  function uid(x){assert(str(x)&&/^[\w-]+$/.test(x)&&!ids.has(x));ids.add(x)}
  assert(name(book.guild)&&Array.isArray(book.raids))
  let total=0
  for(const r of book.raids){
    uid(r.id)
    assert(name(r.name)&&/^\d{4}-\d\d-\d\d$/.test(r.date)&&Array.isArray(r.members)&&r.members.every(x=>name(x))&&Array.isArray(r.rows))
    assert(!r.fights||Array.isArray(r.fights))
    if(r.settlements!==undefined){
      assert(Array.isArray(r.settlements))
      const keys=new Set()
      for(const s of r.settlements){
        assert(str(s.key,1024)&&!keys.has(s.key)&&name(s.name)&&str(s.reason,300)&&typeof s.done==='boolean')
        keys.add(s.key)
        assert(s.group===undefined||str(s.group,1024))
        assert(s.count===undefined||Number.isInteger(s.count)&&s.count>0&&s.count<=80)
        assert(Array.isArray(s.options)&&s.options.length>0)
        for(const o of s.options)assert(str(o.person)&&Number.isSafeInteger(o.amount)&&o.amount>=0&&str(o.source,12)&&str(o.time,12)&&Number.isInteger(o.line))
      }
    }
    if(r.pulls!==undefined){
      assert(Array.isArray(r.pulls))
      for(const p of r.pulls){
        assert(name(p.id)&&name(p.boss)&&name(p.stamp)&&['击杀','未击杀','未结束'].includes(p.result))
        assert(Number.isSafeInteger(p.start)&&Number.isSafeInteger(p.duration)&&p.duration>0&&typeof p.key==='string'&&/^[a-f0-9]{64}$/.test(p.key))
        assert(Array.isArray(p.players)&&p.players.every(u=>name(u.person)&&Number.isFinite(u.actual)&&u.actual>=0))
      }
    }
    if(r.projections!==undefined){
      assert(Array.isArray(r.projections))
      for(const p of r.projections)forecast(p)
    }
    for(const f of r.fights||[]){
      uid(f.id)
      assert(name(f.boss)&&name(f.stamp)&&['击杀','未击杀','未知'].includes(f.result)&&Array.isArray(f.people))
      const seen=new Set()
      for(const p of f.people){
        assert(name(p.person)&&!seen.has(p.person)&&Array.isArray(p.gear)&&p.gear.length>=17&&p.gear.length<=19)
        if(p.profile!==undefined)assert(validProfile(p.profile))
        seen.add(p.person)
        for(const slot of p.gear)assert(Array.isArray(slot)&&slot.length===2&&slot.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=9999999))
      }
    }
    for(const e of r.rows){
      uid(e.id)
      if(e.sourceKey!==undefined)assert(str(e.sourceKey,1024))
      assert(name(e.name)&&str(e.person)&&str(e.note,300)&&str(e.file,260)&&Number.isFinite(e.at)&&e.at>=0&&str(e.time,12))
      if(e.kind==='loot'){
        assert(e.itemId===undefined||Number.isInteger(e.itemId)&&e.itemId>0&&e.itemId<=9999999)
        assert(str(e.boss)&&quality.includes(e.quality)&&statuses.includes(e.status)&&Number.isInteger(e.qty)&&e.qty>0&&e.qty<=9999&&(e.status!=='已分配'||name(e.person)))
      }else{
        assert(['in','out'].includes(e.kind)&&Number.isSafeInteger(e.amount)&&e.amount>0)
        assert(e.scope===undefined||['guild','both','personal'].includes(e.scope))
        if(e.scope==='both'||e.scope==='personal')assert(name(e.person))
        total+=e.amount
        assert(Number.isSafeInteger(total))
      }
    }
  }
}
export function copper(v){
  const s=String(v).trim().replace(/[,，]/g,'')
  if(!/^\d+(\.\d{1,4})?$/.test(s))throw Error('请输入正数，最多四位小数')
  const [a,b='']=s.split('.')
  const n=Number(a+b.padEnd(4,'0'))
  if(!Number.isSafeInteger(n)||n<=0)throw Error('请输入有效的非零金额')
  return n
}
export function gold(n,group=true){
  const a=Math.abs(n),b=String(a%10000).padStart(4,'0').replace(/0+$/,'')
  return (n<0?'-':'')+Math.floor(a/10000).toLocaleString('en-US',{useGrouping:group})+(b?'.'+b:'')
}
export function stats(rows){
  const t={loot:0,in:0,out:0,pending:0}
  for(const e of rows){
    if(e.scope==='personal')continue
    t[e.kind]+=e.kind==='loot'?e.qty:e.amount
    if(e.kind==='loot'&&e.status==='待分配')t.pending+=e.qty
  }
  t.net=t.in-t.out
  return t
}
export function clock(seconds){
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,Math.floor(seconds)%60].map(x=>String(x).padStart(2,'0')).join(':')
}

