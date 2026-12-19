// Runs before npm ci and never opens user data or contacts a provider.
import { execFileSync } from 'node:child_process'
import { accessSync, constants, existsSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { speakerDigest } from './speaker-model.mjs'

function check(ok,label,fix,required=true){
  console.log((ok?'✓ ':required?'✗ ':'· ')+label+(ok?'':' — '+fix))
  if(!ok&&required)process.exitCode=1
}
const desktop=process.argv.includes('--desktop')
const windows=process.platform==='win32'
const mac=process.platform==='darwin'
const run=(program,args)=>{
  try{return execFileSync(program,args,{encoding:'utf8',timeout:10000,stdio:['ignore','pipe','ignore']}).trim()}
  catch{return ''}
}
const version=mac?run('/usr/bin/sw_vers',['-productVersion']):''
if(windows)check(process.arch==='x64','Windows '+process.arch,'请使用 x64 版 Node.js 和 Windows')
else check(mac&&Number.parseInt(version)>=15,'macOS '+(version||'未知'),'桌面应用需要 macOS 15 或更新版本')
if(!windows)check(['arm64','x64'].includes(process.arch),'架构 '+process.arch,'需要 Apple Silicon 或 Intel Mac')
check(Number(process.versions.node.split('.')[0])>=24,'Node.js '+process.versions.node,'请安装 Node.js 24')
if(!windows)check(!!run('/usr/bin/xcrun',['--find','swiftc'])&&!!run('/usr/bin/xcrun',['--sdk','macosx','--show-sdk-path']),'Swift 与 macOS SDK','请安装 Xcode Command Line Tools')
check(existsSync('package-lock.json')&&existsSync('native/Capture.swift'),'源码和依赖清单','请从完整的项目根目录运行')
const installed=existsSync('node_modules/electron/package.json')&&existsSync('node_modules/vite/package.json')
check(installed,'项目依赖','运行 npm ci',desktop)
let runtime=false
try{accessSync(windows?'node_modules/electron/dist/electron.exe':'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron',constants.X_OK);runtime=true}catch{}
check(runtime,'Electron 桌面运行时','安装依赖后运行 npm run setup:electron',desktop)
const model='work/speaker-model.onnx'
if(existsSync(model)){
  check(createHash('sha256').update(readFileSync(model)).digest('hex')===speakerDigest,'本机音色模型校验','运行 npm run setup:speakers 重新下载')
  check(existsSync(windows?'node_modules/sherpa-onnx-win-x64/sherpa-onnx.node':'node_modules/sherpa-onnx-darwin-'+process.arch+'/sherpa-onnx.node'),'本机音色运行库','运行 npm ci，不要省略可选依赖',desktop)
}else console.log('· 音色模型可选。未安装时沿用转写服务的标签。')
if(!process.exitCode)console.log(desktop?'桌面启动前检查通过。':'基础环境检查通过。可用 npm run doctor -- --desktop 检查桌面运行时。')
