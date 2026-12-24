import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {instantiate} from '@ai-ecoverse/wasm-webrtc-audio-processing'
import {Store} from '../src/main/database.ts'
import {AsrJobs} from '../src/main/asr.ts'
import {Recording} from '../src/main/recording.ts'
import {chunkPath,wavHeader} from '../src/main/audio.ts'
import {importAudio} from '../src/main/files.ts'
import type {Source} from '../src/shared/types.ts'

const fields={title:'音轨测试',company:'',industry:'',type:'访谈',startedAt:'',location:'',interviewee:'',participants:'',
  tags:'',background:'',project:'',templateId:'pitch',privateMode:true}
type WorkletMessage={streamSource:Source;streamFrame:number;packet:Int16Array<ArrayBuffer>;startFrame:number;tracks:Record<'mic'|'system',Int16Array<ArrayBuffer>>}

for(const echo of [false,true])test('双音源 AudioWorklet 分轨、暂停、续录、尾包和本地落盘，回声处理 '+echo,async t=>{
  const root=await mkdtemp(join(tmpdir(),'mc tracks-'))
  const store=new Store(':memory:')
  t.after(async()=>{store.db.close();await rm(root,{recursive:true,force:true})})
  const {meeting:{id}}=store.create(fields)
  const jobs=new AsrJobs(store,root,async()=>{throw Error('离线模式不得请求转写')},()=>{})
  const filter=instantiate(await readFile(new URL(import.meta.resolve('@ai-ecoverse/wasm-webrtc-audio-processing/webrtc-audio-processing.wasm'))))
  const rec=new Recording(store,root,null,jobs,()=>{},()=>{},()=>filter.create({sampleRate:16000}))
  const state=await rec.prepare(id,'both',undefined,'',echo)
  assert.equal(state.streaming,echo)
  rec.ready(id)
  const messages:WorkletMessage[]=[]
  class Processor {
    port={postMessage:(msg:WorkletMessage)=>messages.push(msg),onmessage:(_:unknown)=>{}}
    declare process:(inputs:Float32Array[][],outputs:Float32Array[][])=>void
  }
  let worklet!:Processor
  runInNewContext(await readFile('public/recorder.js','utf8'),{
    AudioWorkletProcessor:Processor,sampleRate:16000,Int16Array,
    registerProcessor:(_:string,Class:new (options:unknown)=>Processor)=>{
      worklet=new Class({processorOptions:{sources:['system','mic'],streaming:state.streaming}})
    },
  })
  const command=(command:string)=>worklet.port.onmessage({data:{command}})
  const samples=(n:number)=>{for(let i=0;i<n;i++)worklet.process([[new Float32Array(128).fill(0.25)],[new Float32Array(128).fill(-0.5)]],[[new Float32Array(128)]])}
  async function drain(){
    for(const msg of messages.splice(0)){
      if(msg.packet)rec.stream(id,msg.streamFrame,msg.packet.buffer,msg.streamSource)
      if(msg.tracks)await rec.write(id,{startFrame:msg.startFrame,tracks:{mic:msg.tracks.mic.buffer,system:msg.tracks.system.buffer}})
    }
  }
  command('resume');samples(263);command('pause');await drain()
  await rec.phase(id,'paused')
  samples(80)
  await rec.phase(id,'recording')
  command('resume');samples(37);command('stop');await drain()
  await rec.stop(id)
  assert.equal(store.get(id).durationMs,2400)
  assert.equal(store.get(id).status,'review')
  for(const source of ['mic','system']){
    const chunks=store.audio(id).filter(x=>x.source===source)
    let total=0
    for(const chunk of chunks){
      assert.equal(chunk.startFrame,total)
      const bytes=await readFile(chunkPath(root,chunk))
      assert.equal(bytes.length,44+chunk.frames*2)
      if(source==='system'||!echo)assert.equal(bytes.readInt16LE(44),source==='system'?-16383:8192)
      total+=chunk.frames
    }
    assert.equal(total,38400)
  }
})

test('Windows 本机导入 PCM 和转换 8 kHz 音频，支持中文及特殊字符路径',{skip:process.platform!=='win32'},async t=>{
  const root=await mkdtemp(join(tmpdir(),"会议 & 王's-"))
  const store=new Store(':memory:')
  t.after(async()=>{store.db.close();await rm(root,{recursive:true,force:true})})
  const {meeting:{id}}=store.create(fields)
  for(const rate of [16000,8000]){
    const file=join(root,'测试 '+rate+'.wav')
    const header=wavHeader(rate*2)
    header.writeUInt32LE(rate,24);header.writeUInt32LE(rate*2,28)
    const pcm=Buffer.alloc(rate*2)
    for(let i=0;i<rate;i++)pcm.writeInt16LE(Math.round(5000*Math.sin(440*i*2*Math.PI/rate)),i*2)
    await writeFile(file,Buffer.concat([header,pcm]))
    await importAudio(store,root,root,id,file)
  }
  assert(Math.abs(store.get(id).durationMs-2000)<50)
})

import {windowsPdf} from '../src/main/windows-media.ts'
import {Knowledge} from '../src/main/knowledge.ts'

function samplePdf(pages:number,content='ARR 2026'){
  const stream='BT /F1 12 Tf 20 70 Td ('+content+') Tj ET'
  const objects=['<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count '+pages+' /Kids ['+Array.from({length:pages},(_,i)=>(5+i)+' 0 R').join(' ')+'] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream',
    ...Array(pages).fill('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Contents 4 0 R /Resources << /Font << /F1 3 0 R >> >> >>')]
  let body='%PDF-1.4\n',index='0000000000 65535 f \n'
  objects.forEach((object,i)=>{
    index+=String(body.length).padStart(10,'0')+' 00000 n \n'
    body+=(i+1)+' 0 obj\n'+object+'\nendobj\n'
  })
  return Buffer.from(body+'xref\n0 '+(objects.length+1)+'\n'+index+'trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+body.length+'\n%%EOF')
}

test('Windows 本地 PDF 文字层无需 OCR，扫描件才使用语言包和 30 页限制',async()=>{
  const text=await windowsPdf(samplePdf(31))
  assert.equal(text.length,31)
  assert.deepEqual(text[30],{location:'第 31 页',text:'ARR 2026'})
  await assert.rejects(windowsPdf(Buffer.from('invalid')),/无法打开/)
  await assert.rejects(windowsPdf(samplePdf(31,'')),/30 页/)
  await assert.rejects(windowsPdf(samplePdf(1,''),async()=>{throw Error('进入 OCR')}),/进入 OCR/)
})

test('重新解析失败材料，保留备注和排除选项，刷新检索授权且不产生重复条目',async t=>{
  const store=new Store(':memory:')
  t.after(()=>store.db.close())
  let fail=true
  const kb=new Knowledge(store,()=>false,async(_,bytes)=>{if(fail)throw Error('OCR');return windowsPdf(bytes)})
  const id=store.create(fields).meeting.id
  const file=await kb.import(id,'访谈.pdf',samplePdf(1))
  assert.equal(file.error,'OCR')
  kb.update(id,file.id,'数据待核对',false)
  await assert.rejects(kb.retry(store.create(fields).meeting.id,file.id))
  fail=false
  const done=await kb.retry(id,file.id)
  assert.equal(done.id,file.id);assert.equal(done.error,null);assert.equal(done.notes,'数据待核对')
  assert.equal(done.included,false);assert.equal(done.version,2)
  assert.equal(kb.open(file.id,id).parts[0].text,'ARR 2026')
  await kb.import(id,'访谈.pdf',samplePdf(1))
  assert.equal(kb.list(id).length,1)
})

test('Windows 保留本地播放，录音处理不连接扬声器，网页及 Mac 行为不变',async()=>{
  const {displayOptions,recordingContextOptions}=await import('../src/shared/capture-policy.ts')
  const audio=displayOptions(true).audio
  assert(typeof audio==='object')
  assert.equal(audio.suppressLocalAudioPlayback,false)
  assert.equal(displayOptions(true).systemAudio,'include')
  assert.deepEqual(recordingContextOptions(true),{sampleRate:16000,sinkId:{type:'none'}})
  assert.deepEqual(recordingContextOptions(false),{sampleRate:16000})
  assert.equal(displayOptions(false).audio,true)
})
