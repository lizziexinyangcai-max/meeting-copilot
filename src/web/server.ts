import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { chmod, mkdir, rm, stat } from 'node:fs/promises'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { resolve, join, dirname, extname } from 'node:path'
import { homedir } from 'node:os'
import { spawn } from 'node:child_process'
import type { AppEvent } from '../shared/types.ts'
import { Store } from '../main/database.ts'
import { isSource, parseRange, recoverAudio, safeId, totalFrames, wavRange } from '../main/audio.ts'
import { webService } from './service.ts'

const MAX_UPLOAD=2*1024*1024*1024
const STATIC_TYPES:Record<string,string>={'.svg':'image/svg+xml','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
  '.html':'text/html; charset=utf-8','.png':'image/png','.ico':'image/x-icon'}
const argv=process.argv.slice(2)
const flag=(name:string)=>argv.find(arg=>arg.startsWith(name+'='))?.slice(name.length+1)
const port=Number(flag('--port') ?? '8765')
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('网页端口必须是 1024–65535 内的整数。')
const host='127.0.0.1:'+port
const origin='http://'+host
const root=resolve(flag('--data-dir') ?? join(homedir(),'Library','Application Support','Meeting Copilot Web'))
const legacy=resolve(flag('--desktop-dir') ?? join(homedir(),'Library','Application Support','Meeting Copilot','library'))
const assets=join(__dirname,'ui')
const token=randomBytes(32).toString('hex')
const eventClients=new Set<ServerResponse>()
let service:Awaited<ReturnType<typeof webService>>|undefined

function broadcast(event:AppEvent) {
  const line='data: '+JSON.stringify(event)+'\n\n'
  for(const client of eventClients) {
    if(client.writableLength>1024*1024)client.destroy()
    else client.write(line)
  }
}

function readableToken(value:unknown) {
  return typeof value==='string' && /^[a-f\d]{64}$/.test(value) && timingSafeEqual(Buffer.from(value),Buffer.from(token))
}

function json(res:ServerResponse,code:number,body:unknown) {
  if(res.destroyed || res.writableEnded)return
  res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'})
  res.end(JSON.stringify(body))
}

function writeStrictHeaders(res:ServerResponse) {
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('X-Frame-Options','DENY')
  res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  res.setHeader('Permissions-Policy','microphone=(self), display-capture=(self), camera=()')
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; media-src 'self'; img-src 'self' data:; frame-src https://artificialanalysis.ai/leaderboards/models; frame-ancestors 'none'; form-action 'none'; base-uri 'none'; object-src 'none'")
}

function userError(error:unknown) {
  if(!(error instanceof Error))return '本机操作失败。'
  if(error instanceof SyntaxError)return '无法读取请求格式。'
  if('code' in error && typeof error.code==='string' && /^(E[A-Z]|ERR_)/.test(error.code))return '本机文件或数据库操作失败。请检查文件位置、磁盘空间和权限。'
  return error.message.slice(0,400)
}

async function jsonBody(req:IncomingMessage) {
  const limit=2*1024*1024
  if(Number(req.headers['content-length'])>limit)throw Error('本次操作的数据过大。')
  const chunks:Buffer[]=[]
  let size=0
  for await(const chunk of req){
    const buffer=Buffer.from(chunk)
    size+=buffer.length
    if(size>limit)throw Error('本次操作的数据过大。')
    chunks.push(buffer)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function pcm(encoded:unknown,max:number) {
  if(typeof encoded!=='string'||!encoded.length||encoded.length>Math.ceil(max/3)*4 || !/^[a-z\d+/]*={0,2}$/i.test(encoded))throw Error('录音样本无效。')
  const output=Buffer.from(encoded,'base64')
  if(output.length>max||!output.length||output.length%2)throw Error('录音样本长度无效。')
  return Uint8Array.from(output).buffer
}

function readCommand(input:unknown) {
  if(!input||typeof input!=='object')throw Error('无法读取请求。')
  const body=input as {command?:unknown;args?:unknown}
  if(typeof body.command!=='string'||!Array.isArray(body.args)||body.args.length>6)throw Error('无法读取请求。')
  const {command,args}=body
  if(command==='capture:write'){
    const [id,part]=args
    if(!part||typeof part!=='object'||!Number.isSafeInteger(part.startFrame)||!part.tracks||typeof part.tracks!=='object')throw Error('录音分段无效。')
    return {command,args:[id,{startFrame:part.startFrame,tracks:Object.fromEntries(
      Object.entries(part.tracks).filter(([source])=>source==='mic'||source==='system').map(([source,encoded])=>[source,pcm(encoded,64000)])
    )}]}
  }
  if(command==='capture:stream')return {command,args:[args[0],args[1],pcm(args[2],6400),args[3]]}
  return {command,args}
}

async function copyUpload(req:IncomingMessage,file:string,maximum=MAX_UPLOAD) {
  if(Number(req.headers['content-length'])>maximum)throw Error('上传文件超过大小限制。')
  await mkdir(dirname(file),{recursive:true,mode:0o700})
  let size=0
  const limit=new Transform({transform(chunk,_encoding,done){
    size+=chunk.length
    if(size>maximum)done(Error('上传文件超过大小限制。'))
    else done(null,chunk)
  }})
  try {await pipeline(req,limit,createWriteStream(file,{flags:'wx',mode:0o600}))}
  catch(error){
    if((error as NodeJS.ErrnoException).code!=='EEXIST')await rm(file,{force:true}).catch(()=>{})
    throw error
  }
}

async function readStatic(req:IncomingMessage,res:ServerResponse,path:string) {
  const rel=path==='/'?'index.html':path.slice(1)
  const allowed=rel==='index.html'||rel==='recorder.js'||/^assets\/[a-z\d_.-]+$/i.test(rel)
  if(!allowed){json(res,404,{error:'页面不存在。'});return}
  const file=join(assets,rel)
  const info=await stat(file).catch(()=>null)
  if(!info?.isFile()){json(res,404,{error:'页面不存在。'});return}
  res.writeHead(200,{'Content-Type':STATIC_TYPES[extname(file)]??'application/octet-stream','Content-Length':info.size})
  if(req.method==='HEAD')res.end()
  else await pipeline(createReadStream(file),res)
}

async function handle(req:IncomingMessage,res:ServerResponse) {
  writeStrictHeaders(res)
  if(req.headers.host!==host || (req.headers.origin && req.headers.origin!==origin) || req.headers['sec-fetch-site']==='cross-site'){
    json(res,403,{error:'网页服务只接受本机工作台的请求。'});return
  }
  if(!service){json(res,503,{error:'正在打开网页资料库。'});return}
  const url=new URL(req.url ?? '/',origin)
  const parts=url.pathname.split('/').slice(1)
  const [prefix,next,route,first,last]=parts
  if(prefix==='api'){
    const client=String(req.headers['x-mc-client']??'')
    if(req.method!=='POST' || req.headers.origin!==origin || !readableToken(req.headers['x-mc-access']) || !safeId(client)){
      json(res,403,{error:'浏览器会话已失效，请重新运行网页启动器。'});return
    }
    const engine=service
    if(engine.restoring){json(res,409,{error:'正在恢复资料，请稍后再试。'});return}
    if(next==='rpc' && parts.length===2 && req.headers['content-type']==='application/json'){
      const {command,args}=readCommand(await jsonBody(req))
      json(res,200,{value:await engine.invoke(command,args,client)})
      return
    }
    if((next==='import'||next==='restore')&&parts.length===3&&safeId(route)){
      const name=decodeURIComponent(String(req.headers['x-mc-file']??''))
      if(!name||name.length>700)throw Error('文件名无效。')
      if(next==='import')json(res,200,{value:await engine.importRecording(route,file=>copyUpload(req,file),name)})
      else{
        const file=engine.restorePath(route,client,name)
        await copyUpload(req,file,name.endsWith('.json')?1024:MAX_UPLOAD)
        json(res,200,{value:true})
      }
      return
    }
    json(res,404,{error:'该操作不可用。'});return
  }
  if(req.method!=='GET'&&req.method!=='HEAD'){json(res,405,{error:'该操作不可用。'});return}
  if(prefix==='access'){
    if(!readableToken(next)){json(res,403,{error:'浏览器会话已失效。'});return}
    if(route==='events'&&parts.length===3&&req.method==='GET'){
      res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Connection':'keep-alive'})
      res.write(': connected\n\n')
      eventClients.add(res)
      const pulse=setInterval(()=>res.write(': heartbeat\n\n'),12000)
      res.once('close',()=>{clearInterval(pulse);eventClients.delete(res)})
      return
    }
    if(route==='audio'&&parts.length===5&&safeId(first)&&isSource(last)&&!service.restoring) {
      const chunks=service.store.audio(first,last)
      if(!chunks.length){json(res,404,{error:'找不到音轨。'});return}
      const frames=totalFrames(service.store.audio(first))
      const size=44+frames*2
      const range=typeof req.headers.range==='string'?req.headers.range:null
      const selected=parseRange(range,size)
      if(!selected){res.writeHead(416,{'Content-Range':'bytes */'+size});res.end();return}
      const [start,end]=selected
      const headers:Record<string,string|number>={'Content-Type':'audio/wav','Accept-Ranges':'bytes','Content-Length':end-start+1}
      if(range)headers['Content-Range']='bytes '+start+'-'+end+'/'+size
      res.writeHead(range?206:200,headers)
      if(req.method==='HEAD')res.end()
      else await pipeline(Readable.from(wavRange(service.audio,chunks,frames,start,end)),res)
      return
    }
    if(route==='download'&&parts.length===4&&safeId(first)&&req.method==='GET'){
      const file=service.takeDownload(first)
      if(file){
        try {
          const info=await stat(file.path)
          res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':info.size,
            'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(file.name).replace(/'/g,'%27')})
          await pipeline(file.stream,res)
        }finally{await file.cleanup()}
        return
      }
    }
    json(res,404,{error:'该资源已过期。'});return
  }
  await readStatic(req,res,url.pathname)
}

const server=createServer((req,res)=>{
  void handle(req,res).catch(error=>{
    if(res.headersSent){res.destroy();return}
    json(res,400,{error:userError(error)})
  })
})
server.requestTimeout=15*60*1000
let closing=false
async function stop(){
  if(closing)return
  closing=true
  for(const client of eventClients)client.end()
  server.close()
  await service?.close()
  process.exit(0)
}
async function main(){
  await new Promise<void>((ok,fail)=>{
    server.once('error',fail)
    server.listen(port,'127.0.0.1',()=>{server.removeListener('error',fail);ok()})
  })
  await mkdir(join(root,'library','audio'),{recursive:true,mode:0o700})
  await chmod(root,0o700)
  const store=new Store(join(root,'library','meetings.sqlite'))
  recoverAudio(join(root,'library','audio'),store)
  service=await webService(root,store,legacy,broadcast)
  const launch=origin+'/#access='+token
  console.log('Meeting Copilot 网页版已启动')
  console.log(launch)
  console.log('本机资料：'+root)
  if(argv.includes('--open')){
    const args=existsSync('/Applications/Google Chrome.app')?['-a','Google Chrome',launch]:[launch]
    const child=spawn('/usr/bin/open',args,{stdio:'ignore'})
    child.on('error',()=>{})
  }
  process.once('SIGINT',()=>void stop())
  process.once('SIGTERM',()=>void stop())
}
void main().catch(error=>{
  console.error((error as NodeJS.ErrnoException).code==='EADDRINUSE'?'网页服务端口已使用。请回到已有的页面或结束已有启动窗口。':userError(error))
  process.exit(1)
})
