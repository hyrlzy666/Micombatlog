import {cpSync,copyFileSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,existsSync,readdirSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {seed} from '../wowhead.mjs'
import {hyjalNames} from '../public/items.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
process.chdir(root)
const bundled=existsSync('runtime/node.exe')
const release=process.argv.includes('--release')
const license=(!release&&process.argv[2])||(bundled?'runtime/LICENSE':'')
if(!license||!readFileSync(license,'utf8').includes('Node.js is licensed'))throw Error('Provide the license of the matching Node.js release')
if(process.platform!=='win32'||process.arch!=='x64'||process.versions.node!=='24.20.0')throw Error('Package with Node.js 24.20.0 for Windows x64')
mkdirSync('.test-results',{recursive:true})
const dest=join(mkdtempSync(resolve('.test-results','build-')),'MCL',release?'app':'')
function copy(path,to=path){
 const output=join(dest,to)
 mkdirSync(dirname(output),{recursive:true})
 cpSync(path,output,{recursive:true,force:false,errorOnExist:true})
}
for(const path of ['server.mjs','talents.mjs','simulate.mjs','report.mjs','report.css','recognition.mjs','wowhead.mjs','package.json',...release?[]:['README.md','package-lock.json','启动MCL.cmd','使用说明.txt','tools/build-forever.mjs','tools/stage-windows.mjs','tools/package-windows.ps1','tools/windows']])copy(path)
copy('combat-watch.mjs')
copy('map-textures.mjs')
copy('public/maps')
for(const f of ['LICENSE','gear.json','profiles.json','wowsimcli.exe'])copy('tools/forever/'+f)
if(!release)for(const f of readdirSync('test'))if(f.endsWith('.mjs'))copy('test/'+f)
for(const f of readdirSync('public'))if((!release||!['bg-data.mjs','bg-ui.mjs'].includes(f))&&/\.(mjs|html|css)$/.test(f)||['crest.svg','valley.png'].includes(f))copy('public/'+f)
for(const cls of ['warrior','paladin','shaman','hunter','priest','druid','mage','rogue','warlock'])copy('public/classes/'+cls+'.jpg')
if(existsSync('wowhead-cache/talents/forever-zhcn.json')){
 const dir='wowhead-cache/talents/'
 const talents=JSON.parse(readFileSync(dir+'forever-zhcn.json','utf8'))
 copy(dir+'forever-zhcn.json')
 for(const file of new Set(Object.values(talents).map(t=>t.icon+'.jpg'))){
  if(/^[a-z0-9_-]+\.jpg$/i.test(file)&&existsSync(dir+file))copy(dir+file)
 }
}
for(const id of [...seed,...Object.keys(hyjalNames)])for(const ext of ['json','jpg']){
 const path='wowhead-cache/'+id+'.'+ext
 if(existsSync(path))copy(path)
}
for(const [path,pkg] of Object.entries(JSON.parse(readFileSync('package-lock.json','utf8')).packages)){
 if(!path)continue
 if(!path.startsWith('node_modules/')||path.includes('..'))throw Error('Invalid lock file entry')
 if(JSON.parse(readFileSync(path+'/package.json','utf8')).version!==pkg.version)throw Error('Wrong dependency version: '+path)
 if(path==='node_modules/lucide-static'){
  const icons=readFileSync('server.mjs','utf8').match(/const icons='([^']+)'/)[1].split(' ')
  for(const f of ['LICENSE','package.json',...icons.map(i=>'icons/'+(i==='chest'?'package-open':i)+'.svg')])copy(path+'/'+f)
 }else copy(path)
}
copy(bundled?'runtime/node.exe':process.execPath,'runtime/node.exe')
copy(license,'runtime/LICENSE')
const names=readdirSync(dest,{recursive:true,withFileTypes:true})
const hashes=[]
for(const f of names){
 const path=join(f.parentPath,f.name)
 if(f.isSymbolicLink()||/\.(sqlite|log|env|bak|lua|mp4|webm|zip)$/i.test(path))throw Error('Unexpected content: '+f.name)
 if(f.isFile())hashes.push(createHash('sha256').update(readFileSync(path)).digest('hex')+'  '+path.slice(dest.length+1).replaceAll('\\','/'))
}
if(!release)writeFileSync(join(dest,'SHA256SUMS.txt'),hashes.sort().join('\n')+'\n')
console.log(dest)

