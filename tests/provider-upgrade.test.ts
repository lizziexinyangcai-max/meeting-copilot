import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import WebSocket, { WebSocketServer } from 'ws'
import { hasFileKey, providerKey, updateProviderKeys } from '../src/main/provider-keys.ts'
import { Store, defaults } from '../src/main/database.ts'
import { doubao, deepseek } from '../src/shared/provider-presets.ts'
import { doubaoPacket, DoubaoAsr, readDoubaoPacket } from '../src/main/doubao.ts'
import { validateAsrEndpoint, type AsrProvider, type LiveAsrOptions } from '../src/main/providers.ts'
import { LiveTranscription } from '../src/main/live-asr.ts'
import { AsrJobs, planBatches } from '../src/main/asr.ts'
import { commitChunk, wavHeader } from '../src/main/audio.ts'
import type { AppEvent, MeetingFields, Segment } from '../src/shared/types.ts'

const meeting:MeetingFields = {title:'协议测试',company:'',industry:'',type:'项目路演',startedAt:'',location:'',
  interviewee:'',participants:'',tags:'',background:'',project:'技术尽调',templateId:'pitch',privateMode:false}
const ack = (value:unknown, last=false) => {
  const data=gzipSync(Buffer.from(JSON.stringify(value)))
  const header=Buffer.from([0x11,last?0x93:0x91,0x11,0,0,0,0,0,0,0,0,0])
  header.writeInt32BE(last?-2:1,4)
  header.writeUInt32BE(data.length,8)
  return Buffer.concat([header,data])
}

test('会后补转仅处理导入音轨，跳过已完成的批次，并发布进度',async t=>{
  const root=await mkdtemp(join(tmpdir(),'mc-import-asr-'))
  const store=new Store(':memory:')
  t.after(async()=>{store.db.close();await rm(root,{recursive:true,force:true})})
  const id=store.create(meeting).meeting.id
  const audio=Buffer.alloc(32000)
  for(let frame=0;frame<audio.length/2;frame++)audio.writeInt16LE(500,frame*2)
  for(const [source,startFrame] of [['mic',0],['import',16000],['import',32000]] as const){
    const chunk={meetingId:id,source,startFrame,frames:16000}
    await commitChunk(root,chunk,audio)
    store.addAudio(chunk)
  }
  store.setScopeStatus(id,'import:16000:32000','done')
  store.setScopeStatus(id,'mic:0:16000','failed')
  store.update(id,{status:'processing'})
  let calls=0
  const events:AppEvent[]=[]
  const jobs=new AsrJobs(store,root,async()=>({async transcribeFile(){calls++;return [{text:'合成测试',start:0,end:1}]}}),event=>events.push(event))
  await jobs.start(id,false,false,0,'import')
  assert.equal(calls,1)
  assert.deepEqual(store.segments(id).map(({source,startMs})=>[source,startMs]),[['import',2000]])
  assert.equal(store.scopeStatus(id,'mic:0:16000'),'failed')
  assert.equal(store.get(id).status,'review')
  assert.ok(events.some(event=>event.operation==='asr-progress'&&event.message?.includes('100%')))
})

test('豆包会后转写等待发送缓冲释放再提交音频',async t=>{
  const server=new WebSocketServer({host:'127.0.0.1',port:0})
  await once(server,'listening')
  t.after(()=>new Promise<void>(resolve=>{
    server.clients.forEach(client=>client.terminate())
    server.close(()=>resolve())
  }))
  const descriptor=Object.getOwnPropertyDescriptor(WebSocket.prototype,'bufferedAmount')!
  let backpressure=0
  Object.defineProperty(WebSocket.prototype,'bufferedAmount',{...descriptor,get(){
    if(backpressure<3){backpressure++;return 200000}
    return descriptor.get!.call(this)
  }})
  t.after(()=>Object.defineProperty(WebSocket.prototype,'bufferedAmount',descriptor))
  server.on('connection',socket=>socket.on('message',raw=>{
    const packet=raw as Buffer
    if(packet[1]===0x22){
      assert.equal(gunzipSync(packet.subarray(8)).length,6400)
      socket.send(ack({result:{text:'合成录音转写'}},true))
    }
  }))
  const address=server.address()
  assert.ok(address&&typeof address==='object')
  const client=new DoubaoAsr({baseUrl:'ws://127.0.0.1:'+address.port,model:doubao.model,key:'fixture-key'})
  const result=await client.transcribeFile(Buffer.concat([wavHeader(6400),Buffer.alloc(6400,1)]),{
    signal:AbortSignal.timeout(3000),words:[],
  })
  assert.equal(backpressure,3)
  assert.equal(result[0]?.text,'合成录音转写')
})

test('默认模型迁移保留自定义设置，豆包密钥只允许发往官方 WebSocket',()=>{
  const store=new Store(':memory:')
  const settings=store.getSettings()
  assert.equal(settings.asr.baseUrl,doubao.baseUrl)
  assert.equal(settings.llm.model,deepseek.model)
  assert.equal(settings.chatModel,deepseek.chatModel)
  const old={
    ...settings,asr:{baseUrl:'https://api.openai.com/v1',model:'gpt-transcribe',hasKey:false},
    llm:{baseUrl:'https://api.openai.com/v1',model:'gpt-4.1-mini',hasKey:false},chatModel:'',
  }
  store.db.prepare('INSERT INTO settings VALUES(1,?)').run(JSON.stringify(old))
  assert.equal(store.getSettings().asr.model,doubao.model)
  assert.equal(store.getSettings().llm.model,deepseek.model)
  store.saveSettings(old)
  assert.equal(store.getSettings().asr.model,'gpt-transcribe')
  assert.equal(store.getSettings().llm.model,'gpt-4.1-mini')
  assert.equal(validateAsrEndpoint(doubao.baseUrl,doubao.model),doubao.baseUrl)
  assert.throws(()=>validateAsrEndpoint('wss://example.org/api/v3/sauc/bigmodel_async',doubao.model))
  assert.throws(()=>validateAsrEndpoint(doubao.baseUrl,'gpt-transcribe'))
  store.db.close()
})

test('豆包二进制包使用网络字节序、Gzip、时间戳和结束标记',()=>{
  const data=Buffer.from([0,2,100,128])
  const audio=doubaoPacket('audio',data,true)
  assert.equal(audio[1],0x22)
  assert.equal(audio.readUInt32BE(4),audio.length-8)
  assert.deepEqual(gunzipSync(audio.subarray(8)),data)
  const decoded=readDoubaoPacket(ack({result:{utterances:[{text:'客户 ARR',start_time:240,end_time:725,definite:true,additions:{speaker_id:'2'}}]}},true))
  assert.equal(decoded.last,true)
  assert.deepEqual(decoded.utterances,[{text:'客户 ARR',start:.24,end:.725,definite:true,speakerId:'2'}])
  assert.throws(()=>readDoubaoPacket(audio.subarray(0,6)),/无法解析/)
})

test('豆包 WebSocket 发送鉴权和热词，临时字幕、最终字幕及持续音频',async t=>{
  const server=new WebSocketServer({host:'127.0.0.1',port:0})
  await once(server,'listening')
  t.after(()=>new Promise<void>(resolve=>{
    server.clients.forEach(client=>client.terminate())
    server.close(()=>resolve())
  }))
  const address=server.address()
  assert(address && typeof address==='object')
  const endpoint='ws://127.0.0.1:'+address.port
  let received=0
  const failures:unknown[]=[]
  server.on('connection',(socket,request)=>{
    try {
      assert.equal(request.headers['x-api-key'],'fixture-key')
      assert.equal(request.headers['x-api-resource-id'],doubao.model)
      assert.match(String(request.headers['x-api-request-id']),/^[0-9a-f-]{36}$/)
    } catch(error){failures.push(error);socket.terminate();return}
    socket.on('message',raw=>{
      const data=raw as Buffer
      try {
        const body=gunzipSync(data.subarray(8))
        if(data[1]===0x10){
          const init=JSON.parse(body.toString('utf8'))
          assert.equal(init.audio.format,'pcm')
          assert.equal(init.request.enable_nonstream,true)
          assert.equal(init.request.enable_speaker_info,true)
          assert.equal(init.request.ssd_version,'200')
          assert.deepEqual(JSON.parse(init.request.corpus.context).hotwords,[{word:'ARR'}])
          return
        }
        received+=body.length
        if(data[1]===0x20)socket.send(ack({result:{utterances:[{text:'客户',definite:false}]}}))
        if(data[1]===0x22)socket.send(ack({result:{utterances:[{text:'客户 ARR',start_time:45,end_time:350,definite:true}]}},true))
      } catch(error){failures.push(error);socket.terminate()}
    })
  })
  const partial:string[]=[]
  const finals:string[]=[]
  const provider=new DoubaoAsr({baseUrl:endpoint,model:doubao.model,key:'fixture-key'})
  const session=provider.openLive({signal:AbortSignal.timeout(4000),words:['ARR','ARR'],
    onPartial:text=>{if(text)partial.push(text)},onFinal:item=>finals.push(item.text)})
  session.send(Buffer.alloc(6400,1))
  session.send(Buffer.alloc(6400,2))
  await session.stop()
  assert.deepEqual(failures,[])
  assert.deepEqual(partial,['客户'])
  assert.deepEqual(finals,['客户 ARR'])
  assert.equal(received,12800)
})

test('豆包验证失败时显示可操作的鉴权错误',async t=>{
  const server=new WebSocketServer({host:'127.0.0.1',port:0,verifyClient:(_info,accept)=>accept(false,403)})
  await once(server,'listening')
  t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())))
  const address=server.address()
  assert(address && typeof address==='object')
  const provider=new DoubaoAsr({baseUrl:'ws://127.0.0.1:'+address.port,model:doubao.model,key:'fixture-key'})
  await assert.rejects(provider.checkConnection(),/豆包 API Key 或资源权限无效/)
  const session=provider.openLive({words:[],signal:AbortSignal.timeout(2000),onFinal:()=>{assert.fail('不应返回字幕')}})
  session.send(Buffer.alloc(6400))
  await assert.rejects(session.stop(),/豆包 API Key 或资源权限无效/)
})

test('双轨定稿独立持久化，直到本地写盘后才生成覆盖范围',async ()=>{
  const store=new Store(':memory:')
  const id=store.create(meeting).meeting.id
  const options:LiveAsrOptions[]=[]
  const provider:AsrProvider={
    async transcribeFile(){return []},
    openLive(input){
      options.push(input)
      let done!:()=>void
      const settled=new Promise<void>(resolve=>{done=resolve})
      return {send(){},stop(){done();return settled},done:settled}
    },
  }
  const events:AppEvent[]=[]
  const live=new LiveTranscription(store,id,provider,e=>events.push(e))
  live.send('mic',16000,Buffer.alloc(6400))
  live.send('system',19200,Buffer.alloc(6400))
  options[0].onFinal({text:'本机 ARR',start:.02,end:.16})
  options[1].onFinal({text:'远端增长',start:.01,end:.19,speakerId:'1'})
  assert.equal(store.detail(id).segments.length,0)
  live.durable('mic',19200)
  assert.equal(store.detail(id).segments[0].startMs,1020)
  live.durable('system',22400)
  await live.finish()
  assert.deepEqual(store.detail(id).segments.map(item=>[item.source,item.startMs]),[['mic',1020],['system',1210]])
  assert.deepEqual(store.scopes(id).map(x=>x.scope).sort(),['mic:16000:19200','system:19200:22400'])
  assert.deepEqual(store.detail(id).segments[1].speaker,{id:'1',groupStartMs:1200})
  assert(events.some(event=>event.kind==='changed'))
  store.db.close()
})

test('补转按音轨缺口切分 WAV，保留断线前已经校正的确认文字',()=>{
  const store=new Store(':memory:')
  const id=store.create(meeting).meeting.id
  const old:Segment={id:'retained',source:'mic',startMs:60,endMs:100,raw:'曾经的术语',corrected:null,confidence:null,starred:false}
  store.appendLiveSegment(id,'live:mic:0',old)
  store.editSegment(id,old.id,'人工校订',true)
  const incoming:Segment={...old,id:'replace',raw:'补转的新文字'}
  store.upsertSegments(id,'mic:0:3200',[incoming],{source:'mic',startMs:0,endMs:200})
  assert.deepEqual(store.detail(id).segments.map(item=>item.corrected),['人工校订'])
  const wave={meetingId:id,source:'mic' as const,startFrame:0,frames:32000}
  const jobs=[{scope:'mic:3200:12800',status:'done'}]
  assert.deepEqual(planBatches([wave],jobs,'mic',32000,true).map(batch=>[batch.first,batch.end]),[[0,3200],[12800,32000]])
  assert.deepEqual(planBatches([wave],jobs,'mic',32000,true,16000).map(batch=>[batch.first,batch.end]),[[16000,32000]])
  store.db.close()
})

test('麦克风 200 ms 流式包与 WAV 持久化使用同一帧序号，暂停前冲刷尾包',async ()=>{
  const {readFile}=await import('node:fs/promises')
  const {runInNewContext}=await import('node:vm')
  type Message={ack?:string;startFrame?:number;streamFrame?:number;packet?:Int16Array;tracks?:{mic:Int16Array}}
  const messages:Message[]=[]
  class Worklet {
    port={onmessage:(_:unknown)=>{},postMessage:(message:Message)=>messages.push(message)}
  }
  type Processor = Worklet & {process:(input:Float32Array[][],output:Float32Array[][])=>boolean}
  let Constructor: {new(options:unknown): Processor}|undefined
  const source=await readFile(new URL('../public/recorder.js',import.meta.url),'utf8')
  runInNewContext(source,{sampleRate:16000,AudioWorkletProcessor:Worklet,registerProcessor:(_:string,ctor:typeof Constructor)=>{Constructor=ctor}})
  assert(Constructor)
  const recorder=new Constructor({processorOptions:{sources:['mic'],streaming:true}})
  const send=(command:string)=>recorder.port.onmessage({data:{command}})
  const processBlock=()=>recorder.process([[new Float32Array(128).fill(.25)]],[[new Float32Array(128)]])
  send('resume')
  for(let i=0;i<29;i++) processBlock() // 3712 frames
  send('pause')
  processBlock() // discarded while paused
  send('resume')
  for(let i=0;i<26;i++) processBlock() // 3328 frames
  send('stop')
  assert.deepEqual(messages.filter(item=>item.packet).map(item=>[item.streamFrame,item.packet!.length]),
    [[0,3200],[3200,512],[3712,3200],[6912,128]])
  assert.deepEqual(messages.filter(item=>item.tracks).map(item=>[item.startFrame,item.tracks!.mic.length]),[[0,3712],[3712,3328]])
  assert.equal(messages.find(item=>item.packet)?.packet?.[0],8192)
})

import { DoubaoFileAsr, fileResults, savedAudioProvider } from '../src/main/doubao-file.ts'
import { doubaoStandard, doubaoFile } from '../src/shared/provider-presets.ts'

const fileConfig={...doubao,key:'fixture-key'}
const fileSample=Buffer.concat([wavHeader(32000),Buffer.alloc(32000,5)])
const fileReply=(code:string,body:unknown={},status=200)=>new Response(JSON.stringify(body),{status,headers:{'X-Api-Status-Code':code}})
const fileResult={result:{utterances:[{text:'会议测试',start_time:123,end_time:960,additions:{speaker:'0'}}]}}

test('文件识别仅使用官方地址和原豆包凭据，校验授权目标与识别时间戳',()=>{
  assert.throws(()=>savedAudioProvider({...fileConfig,baseUrl:'https://example.org'},{file:true,destination:doubaoStandard}))
  assert.throws(()=>savedAudioProvider(fileConfig,{file:true,destination:{...doubaoStandard,baseUrl:'https://example.org'}}))
  assert.throws(()=>savedAudioProvider(fileConfig,{file:true,destination:doubao}))
  assert.equal(savedAudioProvider(fileConfig,{destination:doubao}),undefined)
  assert.deepEqual(fileResults(fileResult),[{text:'会议测试',speakerId:'0',start:.123,end:.96}])
  assert.throws(()=>fileResults({result:{utterances:[{text:'缺失时间戳'}]}}))
  assert.throws(()=>fileResults({}))
})

test('豆包文件标准版按任务编号查询，排队中不重复提交，保留分句和热词',async t=>{
  const calls:string[]=[]
  let accepted:string|undefined
  t.mock.method(globalThis,'fetch',async (url:string,init:RequestInit)=>{
    const headers=new Headers(init.headers)
    assert.equal(init.redirect,'error')
    assert.equal(headers.get('X-Api-Resource-Id'),doubaoStandard.model)
    assert.equal(headers.get('X-Api-Key'),fileConfig.key)
    const id=headers.get('X-Api-Request-Id')
    calls.push(url)
    if(calls.length===1){
      assert.equal(url,doubaoStandard.baseUrl)
      assert.ok(id)
      const req=JSON.parse(String(init.body))
      assert.deepEqual(Buffer.from(req.audio.data,'base64'),fileSample)
      assert.deepEqual(JSON.parse(req.request.corpus.context).hotwords,[{word:'测试'}])
      assert.equal(req.request.show_utterances,true)
      assert.equal(req.request.enable_speaker_info,true)
      return fileReply('20000000')
    }
    assert.equal(url,'https://openspeech.bytedance.com/api/v3/auc/bigmodel/query')
    assert.equal(id,accepted)
    assert.equal(init.body,'{}')
    return calls.length===2?fileReply('20000002'):fileReply('20000000',fileResult)
  })
  const result=await new DoubaoFileAsr(fileConfig).transcribeFile(fileSample,{
    words:['测试','测试'],signal:AbortSignal.timeout(8000),task:{save:id=>{accepted=id}},
  })
  assert.equal(calls.length,3)
  assert.deepEqual(result,fileResults(fileResult))
})

test('豆包极速版直传不轮询，拒绝时不重发、不显示服务端敏感内容',async t=>{
  let calls=0
  t.mock.method(globalThis,'fetch',async (url:string,init:RequestInit)=>{
    assert.equal(url,doubaoFile.baseUrl)
    assert.equal(new Headers(init.headers).get('X-Api-Resource-Id'),doubaoFile.model)
    return ++calls===1?fileReply('45000030',{message:'sensitive'},403):fileReply('20000000',fileResult)
  })
  const provider=savedAudioProvider(fileConfig,{file:true,destination:doubaoFile})!
  const options={signal:AbortSignal.timeout(2000),words:[]}
  await assert.rejects(provider.transcribeFile(fileSample,options),(err:Error)=>err.message.includes('403')&&!err.message.includes('sensitive'))
  assert.equal(calls,1)
  assert.deepEqual(await provider.transcribeFile(fileSample,options),fileResults(fileResult))
  assert.equal(calls,2)
  await assert.rejects(provider.transcribeFile(fileSample,{...options,signal:AbortSignal.abort()}))
  assert.equal(calls,2)
})

test('已提交的文件任务跨重启仅查询结果，逐字稿落盘后清理编号',async t=>{
  const root=await mkdtemp(join(tmpdir(),'mc-file-task-'))
  const path=join(root,'store.db')
  let store=new Store(path)
  t.after(async()=>{store.db.close();await rm(root,{recursive:true,force:true})})
  const id=store.create(meeting).meeting.id
  const chunk={meetingId:id,source:'import' as const,startFrame:0,frames:16000}
  await commitChunk(root,chunk,fileSample.subarray(44))
  store.addAudio(chunk)
  const scope='import:0:16000'
  store.setScopeStatus(id,scope,'failed')
  store.saveFileTask(id,scope,'accepted-id')
  store.db.close()
  store=new Store(path)
  let calls=0
  t.mock.method(globalThis,'fetch',async (url:string,init:RequestInit)=>{
    calls++
    assert.ok(url.endsWith('/query'))
    assert.equal(new Headers(init.headers).get('X-Api-Request-Id'),'accepted-id')
    assert.equal(init.body,'{}')
    return fileReply('20000000',fileResult)
  })
  const jobs=new AsrJobs(store,root,async()=>{throw Error('不应改用其他配置')},()=>{})
  await jobs.start(id,false,false,0,'import',new DoubaoFileAsr(fileConfig))
  assert.equal(calls,1)
  assert.equal(store.segments(id)[0].raw,'会议测试')
  assert.equal(store.fileTask(id,scope),undefined)
  assert.equal(store.scopeStatus(id,scope),'done')
})


test('文件密钥独立替换、保留和清除，不覆盖流式、飞书及自定义模型凭据',()=>{
  const original={asr:{url:doubao.baseUrl,key:'stream-fixture'},llm:{url:deepseek.baseUrl,key:'llm-fixture'},
    feishu:{url:'feishu',key:'feishu-fixture'},'model:custom':{url:'custom',key:'model-fixture'}}
  const update=(keys:Parameters<typeof updateProviderKeys>[0],asrFileKey?:string)=>
    updateProviderKeys(keys,{...defaults,asrFileKey},doubao.baseUrl,deepseek.baseUrl)
  const saved=update(original,' file-fixture ')
  assert.equal(hasFileKey(saved),true)
  assert.equal(providerKey(saved,'asr',doubao.baseUrl,true),'file-fixture')
  assert.equal(providerKey(saved,'asr',doubao.baseUrl),'stream-fixture')
  assert.equal(providerKey(saved,'llm',deepseek.baseUrl),'llm-fixture')
  assert.deepEqual(update(saved),saved)
  const replaced=update(saved,'replacement')
  assert.equal(providerKey(replaced,'asr',doubao.baseUrl,true),'replacement')
  assert.deepEqual(update(replaced,''),original)
  assert.equal(providerKey(update(replaced,''),'asr',doubao.baseUrl,true),'stream-fixture')
  assert.equal(hasFileKey(original),false)
})

test('仅配置豆包文件密钥时不启用流式转写，禁止把文件密钥交给其他端点',()=>{
  const saved=updateProviderKeys({},{...defaults,asrFileKey:'file-only-fixture'},doubao.baseUrl,deepseek.baseUrl)
  assert.equal(providerKey(saved,'asr',doubao.baseUrl,true),'file-only-fixture')
  assert.equal(providerKey(saved,'asr',doubao.baseUrl),'')
  assert.throws(()=>providerKey(saved,'asr','https://example.org',true))
  assert.throws(()=>providerKey(saved,'llm',doubao.baseUrl,true))
  assert.throws(()=>updateProviderKeys(saved,{...defaults,asrFileKey:'new key'},doubao.baseUrl,deepseek.baseUrl))
  assert.throws(()=>updateProviderKeys(saved,{...defaults,asrFileKey:'new'},'https://example.org',deepseek.baseUrl))
})

test('会前主题与本场材料自动选词，定稿只在新连接加入内置词',async t=>{
  const store=new Store(':memory:')
  t.after(()=>store.db.close())
  const id=store.create({...meeting,title:'芯片设计访谈',project:''}).meeting.id
  const other=store.create({...meeting,title:'其他'}).meeting.id
  const file=(mid:string,key:string,text:string,included=1)=>{
    store.db.prepare(`INSERT INTO materials(id,meeting_id,path,name,type,size,mtime,hash,version,created_at,included)
      VALUES(?,?,'upload',?,'txt',1,1,?,1,'2026',?)`).run(key,mid,key,key,included)
    store.db.prepare("INSERT INTO material_chunks(material_id,location,content) VALUES(?,'1',?)").run(key,text)
  }
  file(id,'a','私密客户甲 光模块 硅光子 光引擎')
  file(id,'b','托卡马克 量子计算',0)
  file(other,'c','数控机床')
  const calls:LiveAsrOptions[]=[]
  const live=new LiveTranscription(store,id,{async transcribeFile(){return []},openLive(input){
    calls.push(input)
    let finish!:()=>void
    const done=new Promise<void>(resolve=>{finish=resolve})
    return {send(){},stop(){finish();return done},done}
  }},()=>{})
  live.send('mic',0,Buffer.alloc(16000*2*6))
  assert(calls[0].words.includes('NRE'))
  assert(calls[0].words.includes('CPO'))
  for(const w of ['托卡马克','量子计算','数控机床','私密客户甲','灵巧手'])assert(!calls[0].words.includes(w))
  live.durable('mic',16000*6)
  for(const start of [0,4])calls[0].onFinal({text:'灵巧手「秘密客户」',start,end:start+1})
  assert.equal(calls.length,1)
  live.pause()
  live.send('mic',16000*6,Buffer.alloc(3200))
  assert(calls[1].words.includes('灵巧手'))
  assert(!calls[1].words.includes('秘密客户'))
  assert.equal(store.dictionary().length,0)
  await live.finish()
  store.db.prepare("INSERT INTO material_scopes VALUES(?,'library','[]',0)").run(id)
  assert(!store.asrTerms(id).includes('CPO'))
  store.saveSettings({...store.getSettings(),contextHotwords:false})
  assert.deepEqual(store.asrTerms(id),[])
  store.saveSettings({...store.getSettings(),contextHotwords:true})
  store.update(id,{privateMode:true})
  assert.deepEqual(store.asrTerms(id),[])
})

test('本机导入按内容去重，改名不重复追加，同名不同内容仍可导入',{skip:!['darwin','win32'].includes(process.platform)},async t=>{
  const {importAudio}=await import('../src/main/files.ts')
  const {writeFile,readdir}=await import('node:fs/promises')
  const root=await mkdtemp(join(tmpdir(),'mc-import-repeat-'))
  const store=new Store(':memory:')
  t.after(async()=>{store.db.close();await rm(root,{recursive:true,force:true})})
  const id=store.create(meeting).meeting.id
  const path=join(root,'访谈.wav')
  const copy=join(root,'改名.wav')
  await writeFile(path,fileSample)
  await writeFile(copy,fileSample)
  assert.equal(await importAudio(store,root,root,id,path),true)
  assert.equal(await importAudio(store,root,root,id,copy),'duplicate')
  assert.equal(store.audio(id,'import').length,1)
  const changed=Buffer.from(fileSample)
  changed[120]^=128
  await writeFile(path,changed)
  assert.equal(await importAudio(store,root,root,id,path),true)
  assert.equal(store.audio(id,'import').length,2)
  assert.equal((await readdir(join(root,id,'originals'))).length,2)
})

test('旧版重复导入的两份完整相同录音只处理一次，断点重试不会再次提交',async t=>{
  const {mkdir,writeFile}=await import('node:fs/promises')
  const root=await mkdtemp(join(tmpdir(),'mc-import-old-'))
  const store=new Store(':memory:')
  t.after(async()=>{store.db.close();await rm(root,{recursive:true,force:true})})
  const id=store.create(meeting).meeting.id
  await mkdir(join(root,id,'originals'),{recursive:true})
  for(const startFrame of [0,16000]){
    const part={meetingId:id,source:'import' as const,startFrame,frames:16000}
    await writeFile(join(root,id,'originals',startFrame+'.wav'),fileSample)
    await commitChunk(root,part,fileSample.subarray(44))
    store.addAudio(part)
  }
  let calls=0
  const jobs=new AsrJobs(store,root,async()=>({async transcribeFile(wav){
    calls++;assert.equal(wav.length,fileSample.length)
    return [{text:'回归测试'}]
  }}),()=>{})
  await jobs.start(id,false,false,0,'import')
  store.setScopeStatus(id,'import:16000:32000','pending')
  await jobs.start(id,false,false,0,'import')
  assert.equal(calls,1)
  assert.equal(store.audio(id).length,2)
  assert.equal(store.segments(id).length,1)
  assert.match(store.detail(id).warning,/两份相同/)
})

test('多段录音按文件边界拼接，保留历史逐字稿，重试只提交失败段和新增段',{skip:!['darwin','win32'].includes(process.platform)},async t=>{
  const {importAudio}=await import('../src/main/files.ts')
  const {writeFile}=await import('node:fs/promises')
  const root=await mkdtemp(join(tmpdir(),'mc-multi-'))
  const store=new Store(':memory:')
  t.after(async()=>{store.db.close();await rm(root,{recursive:true,force:true})})
  const id=store.create(meeting).meeting.id
  const add=async(n:number)=>{
    const file=join(root,n+'.wav')
    await writeFile(file,Buffer.concat([wavHeader(64000),Buffer.alloc(64000,n)]))
    return importAudio(store,root,root,id,file)
  }
  await add(3);await add(2);await add(1)
  assert.equal(await add(2),'duplicate')
  assert.equal(store.detail(id).meeting.durationMs,6000)
  const rows=()=>store.detail(id).recordings!
  assert.deepEqual(rows().map(r=>[r.name,r.startMs,r.durationMs]),[['3.wav',0,2000],['2.wav',2000,2000],['1.wav',4000,2000]])
  const calls:number[]=[]
  const asr=new AsrJobs(store,root,async()=>({batchSeconds:120,async transcribeFile(wav){
    const n=wav[44];calls.push(n)
    if(calls.length===2)throw Error('test interrupted')
    return [{text:'segment '+n}]
  }}),()=>{})
  await assert.rejects(asr.start(id,false,false,0,'import'),/test interrupted/)
  assert.deepEqual(calls,[3,2,1])
  assert.deepEqual(rows().map(r=>r.state),['已转写','待重试','已转写'])
  const first=store.segments(id)[0]
  await add(4)
  await asr.start(id,false,false,0,'import')
  assert.deepEqual(calls,[3,2,1,2,4])
  assert.deepEqual(store.segments(id).map(s=>s.startMs),[0,2000,4000,6000])
  assert.deepEqual(store.segments(id)[0],first)
  assert.ok(rows().every(r=>r.state==='已转写'))
  await asr.start(id,false,false,0,'import')
  assert.equal(calls.length,5)
  store.db.exec('DELETE FROM recording_parts')
  assert.equal(rows()[0].name,'历史导入录音')
  assert.equal(rows()[0].durationMs,8000)
})
