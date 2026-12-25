import {seed,item} from '../wowhead.mjs'
const ids=seed.slice()
async function warm(){
 while(ids.length){
  const id=ids.shift()
  try{const d=await item(id);console.log(id,d.name,d.level,d.desc.slice(0,4),d.desc.slice(-2))}catch(e){console.log('FAIL',id,e.message)}
  await new Promise(r=>setTimeout(r,350))
 }
}
await Promise.all([warm(),warm(),warm()])
