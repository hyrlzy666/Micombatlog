import {stateAt} from './replay-log.mjs'

// Effect radii in world yards (Wowhead Forever spell effects, not targeting range).
// A cone's opening angle isn't logged. Keep its outline schematic.
const spells={
 1295903:{cone:true,radius:100},1295687:{cone:true,radius:100},
 1296425:{radius:10},12674:{radius:10},1271848:{radius:30},
 6524:{radius:20},15588:{radius:10},9573:{radius:8,cone:true},15285:{radius:20},
 1263086:{radius:60},1315237:{radius:40},1288388:{radius:100},
 1288961:{radius:40,cone:true,channel:4000},
 1295704:{mark:true,radius:3,detail:'移除时'},
 1292397:{mark:true,radius:15},1292407:{mark:true,radius:15,estimate:true},
 // Forever's English tooltip and Umbral Expulsion (1271008) list 10 yd.
 // Some localized tooltips still say 20 yd. Show a dashed approximation.
 1270650:{mark:true,radius:10,estimate:true},1270651:{mark:true,radius:10,estimate:true},
 1292375:{mark:true,tether:true},1292376:{mark:true,tether:true},1308207:{mark:true,tether:true},
 1295767:{mark:true},1271351:{mark:true},1271352:{mark:true},1290793:{mark:true},
 1295722:{group:true}
}
const pulse=1100
export function enemyCasts(model){
 const casts=model.casts.filter(e=>model.bosses.has(e.source)||e.spellId===1296425&&!model.players.has(e.source))
 const slashes=casts.filter(e=>e.spellId===1295903)
 // The secondary hit and the wind-up are separate spell IDs for the same swing.
 return casts.filter(e=>e.spellId!==1295687||!slashes.some(s=>s.source===e.source&&Math.abs(s.end-e.t)<150))
}
export function buildMechanics(model,duration){
 const cues=[],casts=enemyCasts(model)
 const effects=model.debuffs.filter(e=>!e.initial&&model.bosses.has(e.source)&&model.players.has(e.target)&&
  (spells[e.spellId]?.mark||spells[e.spellId]?.group)&&e.end>e.t)
 for(const e of casts){
  const rule=spells[e.spellId]||{},target=model.players.has(e.target)?e.target:null
  const interrupted=e.status==='已打断',release=e.end??e.t
  const follows=rule.mark&&effects.some(a=>a.source===e.source&&a.spellId===e.spellId&&Math.abs(a.t-release)<150)
  if(follows&&release===e.t)continue
  const channel=!interrupted&&e.end!=null&&rule.channel&&release===e.t
  const end=channel?release+rule.channel:e.end
  // A missing cast end never becomes a fabricated cooldown or impact.
  const until=interrupted||follows?release:(end??e.t)+(channel?0:pulse)
  cues.push({...e,target,rule,end,until,release,channel,kind:'cast',interrupted})
 }
 for(const e of effects){
  const rule=spells[e.spellId]
  if(rule.group){
   const group=cues.find(c=>c.kind==='group'&&c.source===e.source&&c.spellId===e.spellId&&Math.abs(c.t-e.t)<150)
   if(group){
    group.until=Math.max(group.until,e.end)
    if(!e.removed||group.end!==e.end)group.end=null
    continue
   }
  }
  cues.push({...e,rule,kind:rule.group?'group':'mark',target:rule.group?null:e.target,
   end:e.removed?e.end:null,until:e.removed?e.end:duration+1})
 }
 // Some older encounters have no cast stream. Label damage as a hit,
 // without treating the victim as a preannounced target or inventing an area.
 if(!cues.length)for(const e of model.taken||[]){
  if(e.spellId&&model.bosses.has(e.source)&&model.players.has(e.target))
   cues.push({...e,rule:{},kind:'hit',end:e.t,until:e.t+pulse})
 }
 cues.sort((a,b)=>a.t-b.t)
 // Multiple targets can be recorded a few milliseconds apart. Jump once
 // per wave, to the first frame showing all of its targets.
 let wave
 for(const c of cues){
  c.jump=null
  if(!wave||wave.spell!==c.spell||c.t-wave.t>100)wave=c
  wave.jump=c.t
 }
 return cues
}

export function frameAt(cues,t){
 const active=[]
 let prev,next,after
 for(const c of cues){
  const {jump}=c
  if(jump!=null){
   if(jump<t)prev=c
   if(jump>t){
    if(!next)next=c
    else if(next.spell!==c.spell){after=c;break}
   }
  }
  if(c.t>t)continue
  if(t<c.until)active.push(c)
 }
 // Prefer live marks and wind-ups over the short post-impact highlight.
 active.sort((a,b)=>Number(b.end>t)-Number(a.end>t)||b.t-a.t)
 return {active,prev,next,after}
}

const tau=2*Math.PI
const timeText=ms=>(Math.ceil(ms/100)/10).toFixed(1)+'s'
const rangeText=r=>r.radius?(r.detail||'')+(r.estimate?'约':'')+r.radius+'码'+(r.cone?' · 扇角示意':''):''
const color=c=>c.rule.tether?'#64f2ec':c.rule.mark?'#ffb45d':'#ff7772'
function phase(c,t){
 if(c.kind==='hit')return c.t>t?'下次命中':'命中'
 if(c.t>t)return '下次'
 if(c.kind==='group')return '全团'
 if(c.kind==='mark')return '点名'
 if(c.channel)return '引导'
 if(c.end==null)return '开始'
 if(t>=c.end)return '施放'
 return c.interrupted?'至打断':'读条'
}
function remaining(c,t){
 const ms=(c.t>t?c.t:c.end)-t
 return ms>0?(c.channel&&c.t<=t?'约':'')+timeText(ms):''
}

export function areaFor(c,source,target){
 const {radius,cone,mark}=c.rule
 const center=mark?target:source
 if(!radius||!center)return null
 if(!cone)return {center,radius}
 let angle=c.facing
 if(!Number.isFinite(angle)){
  if(!target||Math.hypot(target.y-source.y,target.x-source.x)<.1)return null
  angle=Math.atan2(target.y-source.y,target.x-source.x)
 }
 return {center,radius,angle}
}
function areaPath(ctx,point,{center,radius,angle}){
 const cone=angle!=null,steps=cone?24:80
 ctx.beginPath()
 if(cone)ctx.moveTo(...point(center))
 for(let i=0;i<=steps;i++){
  const a=cone?angle+(i/steps-.5)*Math.PI/2:tau*i/steps
  const xy=point({x:center.x+Math.cos(a)*radius,y:center.y+Math.sin(a)*radius})
  if(!i&&!cone)ctx.moveTo(...xy)
  else ctx.lineTo(...xy)
 }
 ctx.closePath()
}

function paint(ctx,point,items,options,boxes,w,h,t,reserved){
 const labels=[]
 ctx.save()
 ctx.font='bold 12px "Segoe UI",sans-serif'
 for(const {c,source,target} of items){
  const ink=color(c),a=source&&point(source),b=target&&point(target)
  const area=options.range&&areaFor(c,source,target)
  if(area){
   areaPath(ctx,point,area)
   ctx.fillStyle=ink+(c.end>t?'29':'38');ctx.fill()
   ctx.lineWidth=1.8;ctx.strokeStyle=ink
   if(c.rule.cone||c.rule.estimate)ctx.setLineDash([6,4])
   ctx.stroke();ctx.setLineDash([])
  }
  if(options.link&&a&&b){
   ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b)
   ctx.strokeStyle='#09121fba';ctx.lineWidth=4;ctx.stroke()
   if(!c.rule.tether)ctx.setLineDash([6,4])
   ctx.lineWidth=2.3;ctx.strokeStyle=ink;ctx.stroke();ctx.setLineDash([])
  }
  if(options.mark&&b){
   ctx.beginPath();ctx.arc(...b,15,0,tau)
   ctx.lineWidth=3;ctx.strokeStyle=ink;ctx.stroke()
   ctx.fillStyle=ink;ctx.beginPath();ctx.moveTo(b[0],b[1]-16)
   ctx.lineTo(b[0]-6,b[1]-24);ctx.lineTo(b[0]+6,b[1]-24);ctx.fill()
  }
  const anchor=options.mark&&b||a
  if(!anchor)continue
  const [x,y]=anchor
  if(x<0||x>w||y<0||y>h)continue
  if(options.timer&&c.end>t){
   ctx.beginPath();ctx.arc(x,y,18,-tau/4,tau*((c.end-t)/(c.end-c.t)-.25))
   ctx.strokeStyle='#fff5d7';ctx.lineWidth=2;ctx.stroke()
  }
  if(!options.timer&&!(options.mark&&b)&&!area)continue
  const caption=[c.spell,options.mark&&b&&c.name,area&&rangeText(c.rule),
   options.timer&&remaining(c,t)].filter(Boolean).join(' · ')
  const width=Math.min(w-8,ctx.measureText(caption).width+14),left=Math.max(4,Math.min(x-width/2,w-width-4))
  const top=[-45,24,-66,45,-87,66,-108,87].map(d=>y+d).find(v=>v>=3&&v<h-20&&
    !reserved.some(r=>r.x<left+width&&r.x+r.w>left&&r.y<v+20&&r.y+r.h>v)&&
    !labels.some(l=>l.x<left+width&&l.x+l.w>left&&Math.abs(l.y-v)<21)&&
    !boxes.some(p=>p.x>left-8&&p.x<left+width+8&&p.y>v-10&&p.y<v+29))
  if(top==null)continue
  labels.push({x:left,y:top,w:width})
  ctx.fillStyle='#08121ef2';ctx.fillRect(left,top,width,19)
  ctx.fillStyle=ink;ctx.fillRect(left,top,3,19);ctx.fillText(caption,left+8,top+14,width-12)
 }
 ctx.restore()
 return labels
}

export function setupMechanics(bar,strip,{draw,seek,spellIcon,fillIcon,scheduleSpell,hideSpell}){
 bar.innerHTML='<select aria-label="筛选首领机制"></select>'+
  Object.entries({range:'范围',mark:'点名',link:'连线',timer:'倒计时'}).map(([k,name])=>
   '<label><input type="checkbox" checked data-layer="'+k+'">'+name+'</label>').join('')
 strip.innerHTML='<button aria-label="上一次机制">‹</button><button class="rmEvent"></button><button aria-label="下一次机制">›</button>'
 const filter=bar.querySelector('select'),[back,event,forward]=strip.children
 const timers=[0,1].map(()=>{
  const el=document.createElement('button')
  el.className='rmUpcoming';el.hidden=true
  el.innerHTML='<span></span><b></b>'
  el.onclick=()=>seek(+el.dataset.time)
  filter.before(el)
  return el
 })
 const layers=[...bar.querySelectorAll('input')]
 let all=[],cues=[],units,current,previous,upcoming
 function clear(){
  all=cues=[];units=current=previous=upcoming=null
  filter.replaceChildren();event.replaceChildren();bar.hidden=strip.hidden=true
 }
 function load(model,lookup,duration){
  clear()
  units=lookup
  all=cues=buildMechanics(model,duration)
  if(!all.length)return all
  for(const c of all){
   c.spell||='未知技能'
   if(c.target)c.name=model.label(c.target)
  }
  bar.hidden=strip.hidden=false
  filter.add(new Option('全部机制',''))
  for(const name of new Set(all.map(c=>c.spell)))filter.add(new Option(name,name))
  return all
 }
 bar.onchange=()=>{
  cues=filter.value?all.filter(c=>c.spell===filter.value):all
  draw()
 }
 back.onclick=()=>{if(previous)seek(previous.jump)}
 forward.onclick=()=>{if(upcoming)seek(upcoming.jump)}
 event.onclick=()=>{if(current)seek(current.jump??current.t)}
 event.onpointerenter=event.onpointermove=e=>{if(e.pointerType!=='touch')scheduleSpell(event)}
 event.onpointerleave=hideSpell
 function update(t,states){
  if(!all.length)return
  const options=Object.fromEntries(layers.map(el=>[el.dataset.layer,el.checked]))
  const {active,next,prev,after}=frameAt(cues,t)
  if(back.disabled===!!prev)back.disabled=!prev
  if(forward.disabled===!!next)forward.disabled=!next
  previous=prev;upcoming=next
  timers.forEach((el,i)=>{
   const cue=i?after:next
   const hidden=!options.timer||!cue
   if(el.hidden!==hidden)el.hidden=hidden
   if(el.hidden)return
   if(el.dataset.time!==String(cue.jump)||el.firstChild.textContent!==cue.spell){
    el.firstChild.textContent=cue.spell
    el.dataset.time=cue.jump
    el.setAttribute('aria-label','跳到下一次'+cue.spell)
   }
   const time=timeText(cue.jump-t)
   if(el.lastChild.textContent!==time)el.lastChild.textContent=time
  })
  const c=active[0]||next
  if(current!==c){
   if(event.matches(':hover'))hideSpell()
   current=c;event.disabled=!c
   event.dataset.spellName=c?.spell||''
   if(!c)event.textContent='本场所选机制已结束'
   else{
    event.innerHTML=spellIcon({...c,spellId:Number(c.spellId)||null})+'<span class="rmText"></span><b></b>'
    const box=event.querySelector('[data-spell-id]')
    if(box)fillIcon(box)
    if(event.matches(':hover'))scheduleSpell(event)
   }
  }
  if(c){
   const targets=active.filter(a=>a.spell===c.spell&&a.name)
   const individual=options.timer&&options.mark&&targets.length>1&&targets.some(a=>a.end!==c.end)
   const names=targets.map(a=>individual?[a.name,remaining(a,t)].join(' '):a.name)
   const text=[phase(c,t),c.spell,options.mark&&names.join('、'),options.range&&rangeText(c.rule)].filter(Boolean).join(' · ')
   const timer=options.timer&&!individual?remaining(c,t):''
   if(event.children[1].textContent!==text)event.children[1].textContent=text
   if(event.lastChild.textContent!==timer)event.lastChild.textContent=timer
  }
  const items=[]
  for(const c of active){
   function locate(id){
    const u=units.get(id)
    if(!u)return null
    const live=states.get(u)||stateAt(u,t)
    if(live.dead)return null
    // Hold the impact area at release during the short highlight.
    const s=c.kind==='cast'&&!c.channel&&c.end!=null&&t>c.end?stateAt(u,c.end):live
    return s.x==null||s.dead?null:s
   }
   items.push({c,source:locate(c.source),target:locate(c.target)})
  }
  if(items.length)return (ctx,point,boxes,w,h,reserved)=>paint(ctx,point,items,options,boxes,w,h,t,reserved)
 }
 return {load,update,clear}
}
