import {join} from 'node:path'
import {readFileSync,statSync} from 'node:fs'
import {deflateSync,crc32} from 'node:zlib'

// Only these named floor textures from the local game installation are used.
// Paths in HTTP requests never become filesystem paths.
const textures=new Map([
 ['/maps/3052-1.png','Forever/barrowdeeps'],
 ['/maps/3052-2.png','HD/lp_map_barrowdeeps_vordanaar'],
 ['/maps/3052-3.png','HD/lp_map_barrowdeeps_shadowexpanse'],
 ['/maps/2981-1.png','Forever/hyjalsummit'],
 ['/maps/2981-2.png','Forever/hyjalsummit_undergrove'],
 ['/maps/2981-3.png','Forever/hyjalsummit_rootspire'],
 ['/maps/2981-4.png','Forever/hyjalsummit_pinnacle']
])
const cache=new Map()
export function localFloor(url,logs){
 const name=textures.get(url)
 if(!name||!logs)return null
 const path=join(logs,'..','Interface','AddOns','Lycheepedia_Map','Media','Maps',name+'.blp')
 try{
  const st=statSync(path)
  if(!st.isFile()||st.size>1024*1024)return null
  const old=cache.get(name)
  if(old?.path===path&&old?.time===st.mtimeMs)return old.png
  const png=decodeFloor(readFileSync(path))
  cache.set(name,{path,time:st.mtimeMs,png})
  return png
 }catch{return null}
}
function chunk(type,data){
 const out=Buffer.alloc(data.length+12)
 out.writeUInt32BE(data.length);out.write(type,4);data.copy(out,8)
 out.writeUInt32BE(crc32(out.subarray(4,-4)),out.length-4)
 return out
}
function rgb(c){
 return [Math.round((c>>11)*255/31),Math.round((c>>5&63)*255/63),Math.round((c&31)*255/31),255]
}
// BLP2 / BC1, 1024px square. The maps occupy the top two thirds of the tile.
export function decodeFloor(buf){
 const width=1024,height=683
 if(buf.length<148||buf.toString('ascii',0,4)!=='BLP2'||buf[8]!==2||buf[9]>1||buf[10]!==0||
  buf.readUInt32LE(12)!==width||buf.readUInt32LE(16)!==width)throw Error('Unsupported floor texture')
 let at=buf.readUInt32LE(20)
 if(at<148||buf.readUInt32LE(84)!==524288||at+524288>buf.length)throw Error('Incomplete floor texture')
 const stride=width*4+1,rows=Buffer.alloc(stride*height)
 for(let y=0;y<height;y+=4)for(let x=0;x<width;x+=4,at+=8){
  const a=buf.readUInt16LE(at),b=buf.readUInt16LE(at+2)
  const lo=rgb(a),hi=rgb(b)
  const mix=t=>lo.map((v,i)=>Math.round(v*(1-t)+hi[i]*t))
  const palette=[lo,hi,mix(a>b?1/3:.5),a>b?mix(2/3):[0,0,0,0]]
  let bits=buf.readUInt32LE(at+4)
  for(let j=0;j<4&&y+j<height;j++)for(let i=0;i<4;i++){
   rows.set(palette[bits&3],(y+j)*stride+1+(x+i)*4)
   bits>>>=2
  }
 }
 const hdr=Buffer.alloc(13)
 hdr.writeUInt32BE(width);hdr.writeUInt32BE(height,4);hdr[8]=8;hdr[9]=6
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',hdr),
  chunk('IDAT',deflateSync(rows,{level:2})),chunk('IEND',Buffer.alloc(0))])
}
