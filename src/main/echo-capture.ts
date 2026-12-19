import type { EchoCanceller } from '@ai-ecoverse/wasm-webrtc-audio-processing'
import { CHUNK_FRAMES, RATE } from './audio.ts'

type Packet = {frame:number; pcm:Buffer}
type WaitingMic = Packet & {deadline:number}
type AudioOutput = (frame:number, pcm:Buffer)=>void
export type EchoFactory = ()=>EchoCanceller

const empty = Buffer.alloc(0)
const referenceWaitMs = 400
const referenceHistory = RATE*2
// ScreenCaptureKit can timestamp the system reference later than the acoustic arrival.
// Reading ahead leaves AEC3 a positive echo delay without shifting either saved track.
const referenceLookahead = Math.round(RATE*0.12)
const endOf = ({frame,pcm}:Packet)=>frame+pcm.length/2

function floatSamples(pcm:Buffer) {
  const samples=new Float32Array(pcm.length/2)
  for(let i=0;i<samples.length;i++)samples[i]=pcm.readInt16LE(i*2)/32768
  return samples
}

function pcmSamples(samples:Float32Array) {
  const pcm=Buffer.alloc(samples.length*2)
  let peak=0
  for(const sample of samples)peak=Math.max(peak,Math.abs(sample))
  // Recover some near-end level after AEC attenuation, while leaving peak headroom.
  const gain=peak>0?Math.min(1.35,0.98/peak):1
  for(let i=0;i<samples.length;i++)pcm.writeInt16LE(Math.round(samples[i]*gain*32768),i*2)
  return pcm
}

export class EchoCapture {
  private references:Packet[]=[]
  private referenceEnd=0
  private mic:WaitingMic[]=[]
  private timer?:ReturnType<typeof setTimeout>
  private canceller?:EchoCanceller
  private rawTail:Buffer=empty
  private inputEnd?:number
  private bypass=false
  private readonly chunk=Buffer.alloc(CHUNK_FRAMES*2)
  private chunkFrame=0
  private chunkBytes=0

  constructor(private create:EchoFactory,private stream:AudioOutput,private persist:AudioOutput,private warn:()=>void) {}

  system(frame:number,pcm:Buffer) {
    if(this.bypass)return
    this.references.push({frame,pcm})
    this.referenceEnd=Math.max(this.referenceEnd,frame+pcm.length/2)
    this.references=this.references.filter(packet=>endOf(packet)>this.referenceEnd-referenceHistory)
    this.drain()
  }

  microphone(frame:number,pcm:Buffer) {
    this.mic.push({frame,pcm,deadline:Date.now()+referenceWaitMs})
    this.drain()
  }

  // The helper flushes both sources before acknowledging a pause or stop.
  finish() {
    this.drain(true)
    this.flushFilter()
    this.flushChunk()
    this.references=[]
    this.referenceEnd=0
    this.inputEnd=undefined
  }

  private drain(flush=false) {
    clearTimeout(this.timer)
    while(this.mic.length){
      const packet=this.mic[0]
      const remaining=packet.deadline-Date.now()
      if(!flush&&!this.bypass&&this.referenceEnd<endOf(packet)+referenceLookahead&&remaining>0){
        this.timer=setTimeout(()=>this.drain(),remaining)
        return
      }
      this.mic.shift()
      this.process(packet)
    }
  }

  private reference(frame:number,length:number) {
    const buffer=Buffer.alloc(length)
    const end=frame+length/2
    for(const packet of this.references){
      const first=Math.max(frame,packet.frame), last=Math.min(end,endOf(packet))
      if(last>first)packet.pcm.copy(buffer,(first-frame)*2,(first-packet.frame)*2,(last-packet.frame)*2)
    }
    return buffer
  }

  private process(packet:Packet) {
    let {frame,pcm}=packet
    if(this.inputEnd!==undefined&&frame<this.inputEnd){
      pcm=pcm.subarray((this.inputEnd-frame)*2)
      frame=this.inputEnd
    }
    if(!pcm.length)return
    if(this.inputEnd!==frame)this.flushFilter()
    const first=frame-this.rawTail.length/2
    const original=Buffer.concat([this.rawTail,pcm])
    this.inputEnd=frame+pcm.length/2
    if(this.bypass){this.output(first,original);return}
    let cleaned:Buffer
    try {
      const canceller=this.canceller??=this.create()
      const result=canceller.cancel(floatSamples(pcm),floatSamples(this.reference(frame+referenceLookahead,pcm.length)))
      if(canceller.stats().errors)throw Error('AEC processing failed')
      // Compensate for AEC3's fixed delay so both stored tracks keep their capture timestamps.
      const leading=Math.max(0,canceller.latencySamples-this.rawTail.length/2)
      cleaned=pcmSamples(result.subarray(leading))
      this.rawTail=original.subarray(cleaned.length)
    } catch {
      this.fail()
      this.rawTail=empty
      cleaned=original
    }
    this.output(first,cleaned)
  }

  private flushFilter() {
    const canceller=this.canceller
    if(!canceller)return
    let pcm=this.rawTail
    try {
      if(pcm.length){
        const padding=new Float32Array(canceller.latencySamples)
        const result=canceller.cancel(padding,padding)
        if(canceller.stats().errors)throw Error('AEC processing failed')
        pcm=pcmSamples(result.subarray(result.length-pcm.length/2))
      }
    } catch { this.fail() }
    finally { this.destroy() }
    if(this.inputEnd!==undefined)this.output(this.inputEnd-pcm.length/2,pcm)
    this.rawTail=empty
  }

  private destroy() {
    const canceller=this.canceller
    this.canceller=undefined
    try { canceller?.destroy() } catch { /* Keep recording if the DSP runtime has failed. */ }
  }

  private fail() {
    this.destroy()
    if(!this.bypass){this.bypass=true;this.warn()}
  }

  private output(frame:number,pcm:Buffer) {
    if(!pcm.length)return
    for(let i=0;i<pcm.length;i+=RATE*2/5)this.stream(frame+i/2,pcm.subarray(i,i+RATE*2/5))
    if(this.chunkBytes&&frame!==this.chunkFrame+this.chunkBytes/2)this.flushChunk()
    let used=0
    while(used<pcm.length){
      if(!this.chunkBytes)this.chunkFrame=frame+used/2
      const count=Math.min(pcm.length-used,this.chunk.length-this.chunkBytes)
      pcm.copy(this.chunk,this.chunkBytes,used,used+count)
      this.chunkBytes+=count
      used+=count
      if(this.chunkBytes===this.chunk.length)this.flushChunk()
    }
  }

  private flushChunk() {
    if(this.chunkBytes)this.persist(this.chunkFrame,Buffer.from(this.chunk.subarray(0,this.chunkBytes)))
    this.chunkBytes=0
  }
}
