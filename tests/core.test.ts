import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, open, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../src/main/database.ts'
import { citationsFor, evidenceFor, selectEvidence } from '../src/main/ai.ts'
import { parseTranscription, sseEvents, validateBaseUrl } from '../src/main/providers.ts'
import { CHUNK_FRAMES, commitChunk, parseRange, recoverAudio, totalFrames, wavData, wavHeader, wavRange } from '../src/main/audio.ts'
import { hasSignal, timedSegments } from '../src/main/asr.ts'
import { createBackup, stageRestore } from '../src/main/files.ts'
import { exportText } from '../src/main/exports.ts'
import type { MeetingFields } from '../src/shared/types.ts'

const meeting: MeetingFields={title:'星海半导体管理层访谈',company:'星海半导体',industry:'芯片',type:'项目路演',
  startedAt:'2026-12-04T09:30:00+08:00',location:'上海',interviewee:'王青 CEO',participants:'李华',tags:'融资、管理层',
  project:'星海',background:'尽调准备',templateId:'pitch',privateMode:false}
async function temp(t: TestContext) {
  const root=await mkdtemp(join(tmpdir(),'meeting-copilot-test-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  return root
}

test('读取 macOS 转换 M4A 后的扩展 PCM WAV 头，并拒绝非 PCM 子格式',async t=>{
  const root=await temp(t)
  const audio=Buffer.alloc(3200)
  const standard=wavHeader(audio.length)
  const extension=Buffer.from('16001000040000000100000000001000800000aa00389b71','hex')
  const file=Buffer.concat([standard.subarray(0,36),extension,standard.subarray(36),audio])
  file.writeUInt32LE(file.length-8,4)
  file.writeUInt32LE(40,16)
  file.writeUInt16LE(0xfffe,20)
  const path=join(root,'converted.wav')
  const parse=async()=>{
    await writeFile(path,file)
    const input=await open(path,'r')
    try{return wavData(input.fd)}finally{await input.close()}
  }
  assert.deepEqual(await parse(),{offset:68,bytes:3200})
  file[44]=3
  await assert.rejects(parse(),/音频格式不受支持/)
})

test('SQLite 持久化、中文搜索、校正保留、归档星标及级联删除',async t=>{
  const root=await temp(t)
  const path=join(root,'db.sqlite')
  const store=new Store(path)
  const {meeting:{id}}=store.create(meeting)
  store.note(id,'需追问 DRAM 库存周期')
  const [segment]=timedSegments([{text:'明年 ARR 预计九百万元',start:0.2,end:1.2}], 'mic:0:32000','mic',0,32000)
  store.upsertSegments(id,'mic:0:32000',[segment])
  store.editSegment(id,segment.id,'明年 ARR 预计九千万元',true)
  store.upsertSegments(id,'mic:0:32000',[{...segment,raw:'重跑不能覆盖校正'}])
  store.addDocument(id,{templateId:'pitch',mode:'detailed',model:'test',content:'## 风险\n单一客户集中度偏高',citations:[],evidence:{}})
  store.update(id,{starred:true,archived:true},true)
  store.db.close()
  const reopened=new Store(path)
  assert.equal(reopened.detail(id).notes,'需追问 DRAM 库存周期')
  assert.equal(reopened.detail(id).segments[0].raw,segment.raw)
  assert.equal(reopened.detail(id).segments[0].corrected,'明年 ARR 预计九千万元')
  assert.equal(reopened.search('千万元')[0].timestamp,200)
  assert.equal(reopened.search('王青')[0].id,id)
  assert.equal(reopened.search('单一客户')[0].id,id)
  assert.equal(reopened.list()[0].archived,true)
  assert.equal(reopened.list()[0].starred,true)
  reopened.delete(id)
  assert.equal(reopened.search('半导体').length,0)
  assert.equal(reopened.db.prepare('SELECT COUNT(*) n FROM documents').get()?.n,0)
  assert.equal(reopened.db.prepare('PRAGMA user_version').get()?.user_version,8)
  reopened.db.close()
})

test('双轨同时分段、崩溃恢复、范围回听及空白补齐',async t=>{
  const root=await temp(t)
  const store=new Store(':memory:')
  const {meeting:{id}}=store.create(meeting)
  store.update(id,{status:'recording'})
  const mic={meetingId:id,source:'mic' as const,startFrame:0,frames:CHUNK_FRAMES}
  const system={meetingId:id,source:'system' as const,startFrame:1600,frames:CHUNK_FRAMES}
  const left=Buffer.alloc(CHUNK_FRAMES*2,17),right=Buffer.alloc(CHUNK_FRAMES*2,41)
  await Promise.all([commitChunk(root,mic,left),commitChunk(root,system,right)])
  store.addAudio(mic)
  store.update(id,{durationMs:2000})
  await writeFile(join(root,id,'mic','32000-20.wav'),Buffer.alloc(20))
  await writeFile(join(root,id,'mic','32000-10.wav.part'),Buffer.alloc(64))
  recoverAudio(root,store)
  const found=store.audio(id)
  assert.equal(found.length,2)
  assert.equal(store.detail(id).meeting.status,'review')
  assert.equal(store.detail(id).meeting.durationMs,2100)
  assert.match(store.detail(id).warning,/恢复/)
  const frames=totalFrames(found)
  const body:Uint8Array[]=[]
  for await(const data of wavRange(root,[system],frames,0,43+frames*2))body.push(data)
  const wav=Buffer.concat(body)
  assert.equal(wav.readUInt32LE(24),16000)
  assert.equal(wav.length,44+frames*2)
  assert.deepEqual(wav.subarray(44,44+3200),Buffer.alloc(3200))
  assert.deepEqual(wav.subarray(44+3200),right)
  const sample: Uint8Array[]=[]
  for await(const data of wavRange(root,[system],frames,44+3200-2,44+3200+2))sample.push(data)
  assert.deepEqual(Buffer.concat(sample),Buffer.from([0,0,41,41,41]))
  assert.deepEqual(parseRange('bytes=-10',100),[90,99])
  assert.equal(parseRange('bytes=150-',100),null)
  assert.equal(hasSignal(Buffer.alloc(100)),false)
  assert.equal(hasSignal(left),true)
  assert.equal(wavHeader(left.length).readUInt32LE(40),left.length)
  store.db.close()
})

test('转写解析、时间戳边界和保留确凿的引用编号',()=>{
  const transcript=parseTranscription({segments:[{text:' 有效内容 ',start:-1,end:20,confidence:0.55},{text:'静音',no_speech_prob:0.99}]})
  const [segment]=timedSegments(transcript,'mic:16000:48000','mic',16000,48000)
  assert.equal(segment.startMs,1000)
  assert.equal(segment.endMs,3000)
  assert.equal(segment.confidence,0.55)
  assert.equal(segment.raw,'有效内容')
  assert.deepEqual(parseTranscription({text:'  mixed  '}),[{text:'mixed'}])
  assert.throws(()=>parseTranscription({error:'invalid'}))
  const result=citationsFor(`可追溯 [[seg:${segment.id}]] [[seg:invalid]]`,evidenceFor([segment]))
  assert.deepEqual(result.citations,[segment.id])
  assert.equal(result.evidence[segment.id].raw,segment.raw)
  assert.match(result.content,/来源待核实/)
  assert.equal(selectEvidence([segment],'现在说了什么？')[0],segment)
})

test('SSE 按 UTF-8 字节跨分块解析，阻止不安全的外部 HTTP 地址',async ()=>{
  const bytes=Buffer.from('data: {"delta":"转写"}\r\n\r\ndata: {"delta":"结束"}\n\ndata: [DONE]')
  const response=new ReadableStream<Uint8Array>({start(controller){for(let i=0;i<bytes.length;i+=5)controller.enqueue(bytes.subarray(i,i+5));controller.close()}})
  const events=[]
  for await(const event of sseEvents(response))events.push(event.delta)
  assert.deepEqual(events,['转写','结束'])
  assert.equal(validateBaseUrl('https://example.com/v1/'),'https://example.com/v1')
  assert.equal(validateBaseUrl('http://localhost:11434/v1/'),'http://localhost:11434/v1')
  assert.throws(()=>validateBaseUrl('http://example.com/v1'))
  assert.throws(()=>validateBaseUrl('https://key@example.com/v1'))
})

test('备份与恢复预检读取实际 SQLite，DOCX 输出为有效压缩容器',async t=>{
  const root=await temp(t)
  const audio=join(root,'audio')
  const userData=join(root,'user-data')
  const outside=join(root,'backup')
  await Promise.all([mkdir(audio),mkdir(userData),mkdir(outside)])
  const store=new Store(join(root,'file.sqlite'))
  const {meeting:{id}}=store.create(meeting)
  await createBackup(store,audio,outside)
  const {readdir}=await import('node:fs/promises')
  const [backup]=await readdir(outside)
  const stage=await stageRestore(join(outside,backup),userData)
  const restored=new Store(join(stage,'meetings.sqlite'))
  assert.equal(restored.get(id).title,meeting.title)
  const doc=join(root,'meeting.docx')
  await exportText(doc,'docx',restored.detail(id))
  assert.equal((await readFile(doc)).toString('hex',0,4),'504b0304')
  restored.db.close();store.db.close()
})
