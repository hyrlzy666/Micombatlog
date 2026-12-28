import {attributes,buildTalents,lookupNode} from './talent.mjs'

export function characterUI({esc,api,modal}){
 let catalog,request,hover,timer
 const tip=document.createElement('div')
 tip.className='hoverItem talentTip';tip.hidden=true;document.body.append(tip)
 const label=id=>catalog?.[id]?.name||'节点 '+id
 const image=id=>`<img loading="lazy" src="/talent-icon/${id}" alt="">`
 const delta=n=>n?`<small class="${n>0?'green':'red'}">${n>0?'+':''}${n}</small>`:''
 function hydrate(){
  if(catalog||!document.querySelector('[data-talent]'))return
  request??=api('talents').then(data=>{
   catalog=data
   document.querySelectorAll('[data-talent] .talName').forEach(el=>el.textContent=label(el.closest('[data-talent]').dataset.talent))
  }).catch(()=>{request=null})
 }
 function info(b){
  const id=b.dataset.talent,n=lookupNode(+id),rank=+b.dataset.rank
  const t=catalog?.[id]
  return `<div class="talTitle">${t?image(id):''}<div><b>${esc(label(id))}</b><small>${b.dataset.removed?'上次等级':'当前等级'} ${rank} / ${n?.max||'?'}</small></div></div>
   <div class="talDesc">${esc(t?.desc[rank-1]||'暂无该等级说明')}</div>
   ${n?`<a target="_blank" rel="noopener noreferrer" href="https://www.wowhead.com/forever/cn/spell=${n.spell}">Wowhead · 无限服 ↗</a>`:''}`
 }
 function hide(){clearTimeout(timer);hover=null;tip.hidden=true}
 document.addEventListener('pointerover',e=>{
  const b=e.target.closest('[data-talent]')
  if(!b||b===hover||e.pointerType!=='mouse')return
  hide();hover=b
  timer=setTimeout(()=>{
   if(!b.isConnected||!b.matches(':hover'))return
   tip.innerHTML=info(b);tip.hidden=false
   const r=b.getBoundingClientRect()
   tip.style.left=Math.max(8,Math.min(innerWidth-tip.offsetWidth-8,r.right+10))+'px'
   tip.style.top=Math.max(8,Math.min(innerHeight-tip.offsetHeight-8,r.top))+'px'
  },b.closest('#homeGear')?500:1000)
 })
 document.addEventListener('pointerout',e=>{if(hover&&!hover.contains(e.relatedTarget))hide()})
 window.addEventListener('scroll',hide,true)
 document.addEventListener('click',e=>{
  hide()
  const b=e.target.closest('[data-talent]')
  if(b)modal('天赋详情',info(b))
 })
 function chip(id,rank,change){
  const n=lookupNode(id)
  const value=change?change.old+' → '+change.value:rank+'/'+(n?.max||'?')
  return `<button type="button" data-talent="${id}" data-rank="${rank}" ${change&&!change.value?'data-removed="1"':''} class="talChip ${change?change.value>change.old?'talUp':'talDown':''}">
   ${n?image(id):''}<span class="talName">${esc(label(id))}</span><b>${value}</b></button>`
 }
 function summary(s){
  const p=s.profile
  if(!p)return '<small>缺少天赋与属性快照</small>'
  const build=buildTalents(p.talents)
  const title=build.cls?`<img src="/classes/${build.cls}.jpg" alt="">${build.name} <strong>${build.points.join(' / ')}</strong>`:'天赋未识别'
  return `<span class="talBuild">${title}${s.delta.talents.length?'<em>天赋调整</em>':''}</span>`
 }
 function stats(s){
  return s.profile.stats.map((v,i)=>`<span><small>${attributes[i]}</small><b>${v}</b>${s.previous?delta(v-s.previous.stats[i]):''}</span>`).join('')
 }
 function detail(s,compact=false){
  if(!s.profile)return '<p class="expl">本次记录缺少天赋及属性，请使用含角色信息的无限服战斗日志。</p>'
  const b=buildTalents(s.profile.talents)
  const changes=s.delta.talents
  const nodes=[...b.ranks].sort(([a],[c])=>lookupNode(a).i-lookupNode(c).i)
  return `<div class="talDetail">
   ${compact?'':`<div class="talHead">${summary(s)}<small>开战属性 · ${s.previous?'变化值对比上次参战':'首次记录'}</small></div><div class="talStats">${stats(s)}</div>`}
   ${changes.length?`<div class="talChanges"><b>天赋变化</b><div class="talWrap">${changes.map(c=>chip(c.id,c.value||c.old,c)).join('')}</div></div>`:s.previous?'<small>与上次相比天赋未变</small>':''}
   <div class="talTrees">${(b.trees||[]).map((tree,i)=>`<section><h4>${tree} <b>${b.points[i]} 点</b></h4><div class="talWrap">${nodes.filter(([id])=>lookupNode(id).t===i).map(([id,rank])=>chip(id,rank)).join('')||'<small>未投入点数</small>'}</div></section>`).join('')}</div>
   ${b.unknown.length?`<small>未匹配节点 ${b.unknown.join('、')}，无法自动跑分</small>`:''}
   <small>天赋资料来自 Wowhead · 悬停或点击查看当前等级说明</small>
  </div>`
 }
 function overview(rows){
  if(!rows.length)return '<div class="empty">该团员本场没有快照</div>'
  return rows.map(({player,snap},i)=>`<details class="talRow" ${!i?'open':''}><summary>
   <span class="talWho"><b>${esc(player.name.replace(/-普通-CN$/,''))}</b>${summary(snap)}</span>
   ${snap.profile?`<span class="talStats">${stats(snap)}</span>`:''}
  </summary>${detail(snap,true)}</details>`).join('')
 }
 return {detail,overview,hydrate,summary}
}
