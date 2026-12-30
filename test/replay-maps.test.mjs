import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mapFor,project,backdrop} from '../public/replay-maps.mjs'
import {indexLog} from '../public/replay-log.mjs'
import {decodeFloor,localFloor} from '../map-textures.mjs'

test('读取副本号并选择楼层，兼容旧存档，坐标或副本不匹配时保留网格',async()=>{
 const file=new Blob(['12/29/2026 19:00:00.000  ENCOUNTER_START,234,"弗诺斯",1,5,230\n12/29/2026 19:00:10.000  ENCOUNTER_END,234,"弗诺斯",1,5,1\n'])
 const [pull]=(await indexLog(file)).pulls
 assert.equal(pull.instanceId,230)
 const pos={x:973,y:-355}
 assert.equal(mapFor(pull,pos).url,'/maps/1584-1.jpg')
 assert.equal(mapFor({id:'233'},{x:818,y:-366}).url,'/maps/1584-2.jpg')
 assert.equal(mapFor({id:1084},{x:0,y:-210}).url,'/maps/2159-1.jpg')
 for(const key of ['1584-1','1584-2','2159-1'])assert.ok(existsSync(new URL('../public/maps/'+key+'.jpg',import.meta.url)))
 assert.equal(mapFor({...pull,instanceId:249},pos),null)
 assert.equal(mapFor({id:99999},pos),null)
 assert.equal(mapFor(pull,null),null)
 assert.equal(mapFor(pull,{x:7000,y:-30}),null)
 assert.equal(mapFor({id:3489},{x:0,y:0}),null)
})
test('跟随与缩放保持人物和地图同一点，X 向北、Y 向西',()=>{
 for(const [id,x,y] of [[235,700,180],[3488,1320,-430],[3483,1004,579],[3338,-4728,4612],[3349,-4799,14275]]){
  const m=mapFor({id},{x,y})
  for(const scale of [.3,2,6,18]){
   const [a,b,c,d,e,f]=backdrop(m,{x,y},scale,860,480)
   const {u,v}=project(m,{x:x+9,y:y-7})
   assert.ok(Math.abs(a*u+c*v+e-430-7*scale)<1e-7)
   assert.ok(Math.abs(b*u+d*v+f-240+9*scale)<1e-7)
  }
 }
})
test('海加尔峰的两种坐标原点落在同一位置，梦境之巅单独匹配',()=>{
 const p={id:'3337'},a={x:-5050,y:4890},b={x:a.x+533.333,y:a.y+7133.333}
 const x=project(mapFor(p,a),a),y=project(mapFor(p,b),b)
 assert.ok(Math.hypot(x.u-y.u,x.v-y.v)<.001)
 assert.equal(mapFor({id:3349},{x:-4785,y:14270}).url,'/maps/2981-4.png')
})
test('地图纹理仅读取白名单，损坏和缺失文件安全回退，BC1 按有效画幅解码',()=>{
 assert.equal(localFloor('/maps/../README.md','.'),null)
 assert.equal(localFloor('/maps/3052-1.png',''),null)
 const buf=Buffer.alloc(148+524288)
 assert.throws(()=>decodeFloor(buf))
 buf.write('BLP2');buf[8]=2;buf[9]=1
 buf.writeUInt32LE(1024,12);buf.writeUInt32LE(1024,16);buf.writeUInt32LE(148,20);buf.writeUInt32LE(524288,84)
 assert.throws(()=>decodeFloor(buf.subarray(0,500)))
 const png=decodeFloor(buf)
 assert.equal(png.toString('ascii',1,4),'PNG')
 assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[1024,683])
})
