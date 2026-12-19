import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, cpSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { unzipSync } from 'fflate'
import assert from 'node:assert/strict'

const {productName,version}=JSON.parse(readFileSync('dist-win/package.json','utf8'))
const runtime=JSON.parse(readFileSync('node_modules/electron/package.json','utf8')).version
const filename='electron-v'+runtime+'-win32-x64.zip'
const expected=JSON.parse(readFileSync('node_modules/electron/checksums.json','utf8'))[filename]
const archive=resolve('work',filename)
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex')
mkdirSync('work',{recursive:true})
mkdirSync('outputs',{recursive:true})
if(!existsSync(archive)){
  const response=await fetch('https://github.com/electron/electron/releases/download/v'+runtime+'/'+filename,{signal:AbortSignal.timeout(300000)})
  if(!response.ok)throw Error('Electron 下载失败 HTTP '+response.status)
  const bytes=Buffer.from(await response.arrayBuffer())
  assert.equal(sha256(bytes),expected,'Electron 下载校验失败')
  writeFileSync(archive,bytes)
}
assert.equal(sha256(readFileSync(archive)),expected,'Windows 运行时校验失败')
const root=mkdtempSync(resolve('outputs','win-stage-'))
const dir=join(root,productName)
const name='Meeting-Copilot-'+version+'-Windows-x64.zip'
const zip=join(root,name)
const win=process.platform==='win32'
try{
  mkdirSync(dir)
  if(win)execFileSync('tar.exe',['-xf',archive,'-C',dir])
  else execFileSync('unzip',['-q',archive,'-d',dir])
  renameSync(join(dir,'electron.exe'),join(dir,productName+'.exe'))
  renameSync(join(dir,'electron_wer.dll'),join(dir,productName+'_wer.dll'))
  rmSync(join(dir,'resources/default_app.asar'))
  cpSync('dist-win',join(dir,'resources/app'),{recursive:true})
  cpSync('WINDOWS.md',join(dir,'WINDOWS.md'))
  if(win)execFileSync('tar.exe',['-a','-cf',name,productName],{cwd:root})
  else execFileSync('zip',['-qr',name,productName],{cwd:root})

  // Read back the archive, including the actual executable and any optional native bindings.
  const top=productName+'/'
  const app=top+'resources/app/'
  const pe=[top+productName+'.exe',top+productName+'_wer.dll']
  const required=['main.cjs','preload.cjs','document-parser.cjs','speaker-voice.cjs','ui/index.html','ui/recorder.js','package.json','webrtc-audio-processing.wasm']
  if(existsSync('dist-win/speaker-model.onnx')){
    required.push('speaker-model.onnx','node_modules/sherpa-onnx-node/sherpa-onnx.js')
    for(const lib of ['sherpa-onnx.node','onnxruntime.dll','sherpa-onnx-c-api.dll'])pe.push(app+'node_modules/sherpa-onnx-win-x64/'+lib)
  }
  const paths=new Set()
  const bytes=readFileSync(zip)
  const files=unzipSync(bytes,{filter:entry=>{
    assert(entry.name.startsWith(top)&&!/(?:\.dylib|\.sqlite|\.enc|\.wav|aa-reading\.json|provider-keys\.json|default_app\.asar|document-text|meeting-audio|sherpa-onnx-darwin|\.\.\/)/i.test(entry.name),entry.name)
    paths.add(entry.name)
    return pe.includes(entry.name)||entry.name===app+'package.json'
  }})
  for(const path of required)assert(paths.has(app+path),path)
  for(const path of pe){
    const binary=Buffer.from(files[path])
    assert.equal(binary.toString('ascii',0,2),'MZ')
    const offset=binary.readUInt32LE(60)
    assert.equal(binary.readUInt32LE(offset),0x4550)
    assert.equal(binary.readUInt16LE(offset+4),0x8664,path)
  }
  assert.equal(JSON.parse(Buffer.from(files[app+'package.json']).toString()).main,'main.cjs')
  const output=join('outputs',name)
  renameSync(zip,output)
  writeFileSync(output+'.sha256',sha256(bytes)+'  '+name+'\n')
  console.log('Windows x64 归档校验通过',output,paths.size,'项')
}finally{rmSync(root,{recursive:true,force:true})}
