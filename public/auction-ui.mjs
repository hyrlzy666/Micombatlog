import {gold,copper} from './model.mjs'
import {applySettlement,describeOption} from './auction.mjs'

// The import preview and saved review queue use the same decisions.
export function settlementPanel(el,cases,members,esc,selected=()=>true){
 el.replaceChildren()
 if(!cases.length)return ()=>({cases:[],decisions:new Map()})
 const pending=cases.filter(c=>c.reason)
 const memberOptions=members.map(p=>`<option>${esc(p)}</option>`).join('')
 function card(c,i){
  const first=c.options[0]
  const choice=c.options.map((o,k)=>`<option value="${k}" ${o.person&&!members.includes(o.person)?'disabled':''}>${esc(c.count?'确认发放 · 每人 '+gold(o.amount)+' G':describeOption(o))}</option>`).join('')
  const evidence=c.options.map(o=>`<small>${esc(o.time)} · L${esc(o.line)} · ${esc(c.count?'分钱 '+c.count+' 人 · 人均 '+gold(o.amount)+' G':describeOption(o))}${o.receipt?' · 账单一致 L'+esc(o.receipt):''}</small>`).join('')
  const edit=c.count?`<details><summary>核对工资名单 · ${c.count} 人</summary><div class="payNames">${members.map(m=>`<label class="dropCheck"><input type="checkbox" value="${esc(m)}" ${c.count===members.length?'checked':''}>${esc(m)}</label>`).join('')}</div></details>`:
   `<div class="fields correct" hidden><label>团员<select>${memberOptions}</select></label><label>金额（G）<input inputmode="decimal" value="${first.amount?gold(first.amount,false):''}" placeholder="输入金额"></label></div>`
  return `<div class="deal ${c.reason?'checkDeal':''}" data-index="${i}">
   <div><b>${esc(c.name)}</b>${c.reason?`<p class="dealReason">${esc(c.reason)}</p>`:''}${evidence}</div>
   <select class="decision" aria-label="${esc(c.name)}处理方式">
    ${c.reason?'<option value="">待确认 · 暂不入账</option>':''}${choice}
    ${!c.reason?'<option value="">稍后核对</option>':''}
    ${c.count||c.group?'':'<option value="edit">手动指定团员和金额</option>'}
    <option value="skip">忽略 · 不更改账本</option>
   </select>${edit}</div>`
 }
 el.innerHTML=`<div class="settleBox"><b>拍卖与分金</b><p>按应收应付统计，拍得者记为装备获得者。拾取人只作备注。待确认项不计入收支，保存后可继续核对。</p>
  <div class="settleTotal" aria-live="polite"></div>
  <details class="personalPreview"><summary>本次个人收支 · ${members.length} 人</summary><div></div></details></div>
  ${pending.length?'<h3>需要确认 · '+pending.length+' 项</h3>':''}
  ${cases.slice(0,pending.length).map(card).join('')}
  ${cases.length>pending.length?`<details class="clearDeals"><summary>已匹配的拍卖和流拍 · ${cases.length-pending.length} 条</summary>${cases.slice(pending.length).map((c,i)=>card(c,i+pending.length)).join('')}</details>`:''}`
 const cards=Array.from(el.querySelectorAll('.deal'))
 for(const [i,card] of cards.entries()){
  const sel=card.querySelector('.correct select')
  if(sel)sel.value=cases[i].options[0].person
 }
 function read(strict=true){
  const decisions=new Map(),active=[]
  for(const [i,card] of cards.entries()){
   const c=cases[i],v=card.querySelector('.decision').value
   const include=!!(c.count||c.expense||selected(c.key))
   card.hidden=!include
   if(!include)continue
   active.push(c)
   if(v==='')continue
   if(v==='skip'){decisions.set(c.key,{skip:true});continue}
   try{
    let o=c.options[+v]
    if(v==='edit'){
     const person=card.querySelector('.correct select').value
     if(!person)throw Error('请选择团员')
     o={person,amount:copper(card.querySelector('.correct input').value),time:c.options[0].time,source:'手动核对'}
    }
    if(c.count){
     const people=Array.from(card.querySelectorAll('input:checked'),x=>x.value)
     if(people.length!==c.count)throw Error('请选择 '+c.count+' 位团员，已选 '+people.length+' 位')
     o={...o,people}
    }
    decisions.set(c.key,o)
   }catch(e){if(strict)throw Error(c.name+' · '+e.message)}
  }
  if(strict&&active.some(c=>c.group&&decisions.has(c.key)&&cases.some(d=>d.group===c.group&&!active.includes(d))))throw Error('请同时勾选打包交易中的所有装备')
  return {cases:active,decisions}
 }
 function refresh(){
  const {cases:active,decisions}=read(false)
  const totals=new Map(members.map(m=>[m,{income:0,spend:0}]))
  let income=0,spend=0,sold=0
  for(const c of active){
   const d=decisions.get(c.key)
   if(!d?.amount&&!d?.bundle)continue
   if(!c.count&&!c.expense)sold++
   for(const name of d.people||[d.person]){
    const p=totals.get(name)
    if(!p)continue
    if(c.count||c.expense){p.income+=d.amount;spend+=d.amount}
    else{p.spend+=d.amount;income+=d.amount}
   }
  }
  el.querySelector('.settleTotal').textContent=`拍得 ${sold} 件 · 团队应收 ${gold(income)} G · 应付 ${gold(spend)} G · 待确认 ${active.length-decisions.size} 项`
  el.querySelector('.personalPreview div').innerHTML=`<div><b>团员</b><b>收入</b><b>支出</b><b>净额 G</b></div>`+Array.from(totals,([name,p])=>`<div><span>${esc(name)}</span><span>${gold(p.income)}</span><span>${gold(p.spend)}</span><span class="${p.income<p.spend?'red':'green'}">${gold(p.income-p.spend)}</span></div>`).join('')
 }
 el.oninput=e=>{
  const card=e.target.closest('.deal')
  if(!card)return
  const c=cases[+card.dataset.index]
  if(e.target.matches('.decision')){
   const edit=card.querySelector('.correct')
   if(edit)edit.hidden=e.target.value!=='edit'
   if(c.group){
    const source=c.options[e.target.value]?.source
    for(const [i,d] of cases.entries())if(d.group===c.group){
     cards[i].querySelector('.decision').value=source?String(d.options.findIndex(o=>o.source===source)):e.target.value
    }
   }
  }
  refresh()
 }
 refresh()
 read.refresh=refresh
 return read
}

export function reviewSettlement({$,raid,modal,esc,commit,uid}){
 const r=raid(),pending=r.settlements.filter(s=>!s.done)
 let read
 modal('核对拍卖与分金','<div id="raidSettlement"></div>',()=>{
  const result=read()
  if(!result.decisions.size)throw Error('请先选择要确认的记录')
  return commit(book=>applySettlement(book.raids.find(q=>q.id===r.id),result.cases,result.decisions,uid))
 },'保存核对结果')
 read=settlementPanel($('#raidSettlement'),pending,r.members,esc)
}
