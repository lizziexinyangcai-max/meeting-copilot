// Runs in a dedicated child process. A native model failure must not stop capture.
import { join } from 'node:path'
import { chunksWav, RATE } from './audio.ts'
import type { AudioChunk } from './database.ts'

export type VoiceEntry={first:number;end:number;chunks:AudioChunk[]}
export type Embedding={vector:number[];speechMs:number}
type Stream={acceptWaveform:(input:{sampleRate:number;samples:Float32Array})=>void;inputFinished:()=>void}
type Extractor={createStream:()=>Stream;isReady:(stream:Stream)=>boolean;compute:(stream:Stream,external:boolean)=>Float32Array}

function extract(model:Extractor,pcm:Buffer):Embedding|null {
  const samples=new Float32Array(pcm.byteLength/2)
  const frame=RATE/50
  const levels:number[]=[]
  for(let start=0;start+frame<=samples.length;start+=frame){
    let energy=0
    for(let i=start;i<start+frame;i++){
      samples[i]=pcm.readInt16LE(i*2)/32768
      energy+=samples[i]**2
    }
    levels.push(energy/frame)
  }
  // Count active frames instead of treating trailing silence as evidence.
  const floor=Math.max(1e-7,Math.max(...levels)*0.0005)
  const speechMs=20*levels.filter(v=>v>floor).length
  if(speechMs<460)return null
  const stream=model.createStream()
  stream.acceptWaveform({sampleRate:RATE,samples})
  stream.inputFinished()
  if(!model.isReady(stream))return null
  const raw=model.compute(stream,false)
  const norm=Math.hypot(...raw)
  if(!norm||!Number.isFinite(norm))return null
  return {vector:Array.from(raw,v=>v/norm),speechMs}
}

if(process.send){
  const {SpeakerEmbeddingExtractor}=require('sherpa-onnx-node')
  const model:Extractor=new SpeakerEmbeddingExtractor({
    model:join(__dirname,'speaker-model.onnx'),numThreads:1,provider:'cpu',debug:false,
  })
  process.on('message',({root,entries}:{root:string;entries:VoiceEntry[]})=>{
    const output=entries.map(({first,end,chunks})=>{
      if(!chunks.length||end-first<RATE*0.46)return null
      return extract(model,chunksWav(root,chunks,first,end).pcm)
    })
    process.send!(output)
  })
  process.on('disconnect',()=>process.exit(0))
}
