// Log X increases north, Y west. Work in east/south yards, then project the
// artwork independently so actor distances never depend on map distortion.
// Wowhead zone-floor images use a 1002 x 668 content area inside a 1024 tile.
const classic=[
 [230,'黑石深渊 · 禁闭室','1584-1',[227,228,229,230,232,234,235],.371228,1.2650633,.0007107,.0010661],
 [230,'黑石深渊 · 暗炉城','1584-2',[231,233,236,237,238,239,240,241,242,243,244,245,2789,2790,2791],.3797725,1.4929781,.0006635,.0009953],
 [249,'奥妮克希亚的巢穴','2159-1',[1084],.2305479,.3050484,.0020699,.0031048]
]
const floors={
 3052:['深穴','沃达纳尔监狱','暗影广域'],
 2981:['海加尔峰','渊林','根源尖塔','梦境之巅']
}
// Local linear fits around each encounter on Lycheepedia_Map 1.3.13.
// floor, reference log X/Y, pixel U/V, pixel change per yard east and south.
// Hyjal uses a different origin in the log except on the last floor.
const anchors={
 3489:[1,1210,289,612.2,83.9,0.5891,0.0035,0.0019,0.6678],
 3484:[1,796,-10,787.3,322.6,0.645,0.0099,-0.0209,0.5938],
 3491:[1,784,198,659.7,325.4,0.5792,0.011,-0.0297,0.6064],
 3486:[1,417,-14,793.4,538.3,0.803,-0.0771,0.0802,0.4759],
 3483:[1,1011,592,435.8,201.6,0.4262,-0.2193,-0.0493,0.5297],
 3485:[2,575,-118,410.2,573.5,0.9387,0.0099,0.0069,0.9365],
 3487:[2,982,-97,392.2,186.2,0.9001,-0.007,-0.0015,0.9017],
 3490:[3,1034,-412,473.7,415.9,0.8848,0.0232,-0.002,0.8639],
 3488:[3,1335,-434,492.5,153.4,0.8585,0.0039,0.0006,0.9183],
 3337:[1,-5053,4891,399.7,348.3,0.5548,0.0108,0.0002,0.5118],
 3344:[1,-5064,4484,608.6,348.7,0.5057,-0.0137,-0.006,0.5237],
 3339:[1,-5049,4175,773,343.5,0.5509,-0.0054,-0.0264,0.5043],
 3340:[1,-5050,3871,924.1,345,0.5278,-0.0004,0.0038,0.4979],
 3338:[1,-4720,4636,526.3,174,0.5246,-0.0078,0.0862,0.559],
 3345:[2,-4907,4414,419.7,269.3,0.5383,-0.0092,0.0111,0.5387],
 3346:[2,-5369,3732,788.3,521.7,0.5327,0.0215,0.0071,0.5476],
 3341:[1,-5319,5004,342.6,483.8,0.4951,0.0089,-0.0068,0.5092],
 3342:[1,-5634,5136,280.2,642.6,0.4688,0.0148,0.0403,0.506],
 3343:[1,-5575,5338,179.2,609.7,0.4832,0.0157,0.0454,0.509],
 3347:[3,-5050,4996,676.4,440.3,1.6694,0.0518,-0.0198,1.9152],
 3348:[3,-5038,4990,686.7,417.6,1.6697,0.0523,-0.0195,1.9156],
 3349:[4,-4785,14270,545.8,346.2,4.7943,0,0,4.7966],
}

export function mapFor(pull,bounds){
 if(!bounds)return null
 const id=Number(pull.id)
 let map
 const row=classic.find(r=>r[3].includes(id))
 if(row){
  const [zone,name,file,,u,v,a,d]=row
  map={zone,name,url:'/maps/'+file+'.jpg',source:'Wowhead',width:1002,height:668,
   x:0,y:0,u:u*1002,v:v*668,a:a*1002,b:0,c:0,d:d*668}
 }else if(anchors[id]){
  const [floor,x,y,u,v,a,b,c,d]=anchors[id]
  const zone=id<3400?2981:3052
  const parts=floors[zone],name=parts[0]+(floor>1?' · '+parts[floor-1]:'')
  // Some builds log the unshifted world coordinates in the first three areas.
  const shift=zone===2981&&floor<4&&Math.abs(bounds.y-y-7133.333)<500
  map={zone,name,url:'/maps/'+zone+'-'+floor+'.png',source:'荔枝百科',width:1024,height:683,
   x:x+(shift?533.333:0),y:y+(shift?7133.333:0),u,v,a,b,c,d}
  if(Math.hypot(bounds.x-map.x,bounds.y-map.y)>300)return null
 }
 if(!map||pull.instanceId&&Number(pull.instanceId)!==map.zone)return null
 const {u,v}=project(map,bounds)
 return u>=0&&u<=map.width&&v>=0&&v<=map.height?map:null
}

export function project(m,p){
 const east=m.y-p.y,south=m.x-p.x
 return {u:m.u+m.a*east+m.c*south,v:m.v+m.b*east+m.d*south}
}

// Return the inverse transform for drawing the floor beneath a yard-based camera.
export function backdrop(m,anchor,scale,w,h){
 const {u,v}=project(m,anchor)
 const k=scale/(m.a*m.d-m.b*m.c)
 const a=m.d*k,b=-m.b*k,c=-m.c*k,d=m.a*k
 return [a,b,c,d,w/2-a*u-c*v,h/2-b*u-d*v]
}

export function drawFloor(ctx,map,img,anchor,scale,w,h){
 ctx.save()
 ctx.transform(...backdrop(map,anchor,scale,w,h))
 ctx.globalAlpha=.69
 ctx.drawImage(img,0,0,map.width,map.height,0,0,map.width,map.height)
 ctx.restore()
}

// The inset shows the current viewport on the unwarped floor.
export function overview(ctx,map,img,anchor,scale,w,h,viewWidth,viewHeight){
 const {width,height}=map
 const k=Math.min(w/width,h/height),left=(w-width*k)/2,top=(h-height*k)/2
 ctx.save()
 ctx.translate(left,top);ctx.scale(k,k)
 ctx.beginPath();ctx.rect(0,0,width,height);ctx.clip()
 ctx.drawImage(img,0,0,width,height,0,0,width,height)
 const {u,v}=project(map,anchor)
 const halfW=viewWidth/(2*scale),halfH=viewHeight/(2*scale)
 ctx.beginPath();ctx.rect(0,0,width,height)
 const line=(x,y)=>ctx.lineTo(u+x*map.a+y*map.c,v+x*map.b+y*map.d)
 ctx.moveTo(u-halfW*map.a-halfH*map.c,v-halfW*map.b-halfH*map.d)
 line(halfW,-halfH);line(halfW,halfH);line(-halfW,halfH);ctx.closePath()
 ctx.fillStyle='#030b1666';ctx.fill('evenodd')
 ctx.lineWidth=3/k;ctx.strokeStyle='#ffda83';ctx.stroke()
 ctx.beginPath();ctx.arc(u,v,5/k,0,2*Math.PI);ctx.fillStyle='#fff4c2';ctx.fill()
 ctx.lineWidth=1/k;ctx.strokeStyle='#2d1c09';ctx.stroke()
 ctx.restore()
}
