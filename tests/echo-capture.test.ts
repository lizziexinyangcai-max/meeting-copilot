import assert from 'node:assert/strict'
import test from 'node:test'
import { create } from '@ai-ecoverse/wasm-webrtc-audio-processing/node'
import { CHUNK_FRAMES, RATE } from '../src/main/audio.ts'
import { EchoCapture } from '../src/main/echo-capture.ts'

function waveform(length:number,seed:number) {
  const signal=new Float32Array(length)
  let memory=0
  for(let i=0;i<length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    memory=0.55*memory+(seed/0x80000000-1)*0.45
    signal[i]=memory*(0.18+0.1*Math.sin(i/RATE*31))
  }
  return signal
}

function toPcm(signal:Float32Array) {
  const pcm=Buffer.alloc(signal.length*2)
  for(let i=0;i<signal.length;i++)pcm.writeInt16LE(Math.round(signal[i]*32767),i*2)
  return pcm
}

function projection(pcm:Buffer,reference:Float32Array,from:number,to:number) {
  let product=0, power=0
  for(let i=from;i<to;i++){
    product+=pcm.readInt16LE(i*2)/32768*reference[i]
    power+=reference[i]**2
  }
  return product/power
}

test('真实 AEC3 减少外放回声，同时保留并发的本地声音和录音坐标',()=>{
  const length=RATE*12
  const far=waveform(length,399)
  const near=waveform(length,687)
  near.fill(0,0,RATE*5)
  const echo=new Float32Array(length)
  const mixture=new Float32Array(length)
  for(let i=0;i<length;i++){
    // On the test Mac the speaker signal appears on the system track about 70 ms late.
    echo[i]=0.7*(far[i+1120]??0)+0.22*(far[i+848]??0)-0.1*(far[i+490]??0)
    mixture[i]=near[i]+echo[i]
  }
  const remote=toPcm(far), mic=toPcm(mixture)
  const originalRemote=Buffer.from(remote)
  const streamed:Buffer[]=[]
  const chunks:Buffer[]=[]
  let streamFrame=0, chunkFrame=0
  const capture=new EchoCapture(()=>create({sampleRate:RATE}),(frame,pcm)=>{
    assert.equal(frame,streamFrame)
    assert(pcm.length<=RATE*2/5)
    streamFrame+=pcm.length/2
    streamed.push(pcm)
  },(frame,pcm)=>{
    assert.equal(frame,chunkFrame)
    assert(pcm.length<=CHUNK_FRAMES*2)
    chunkFrame+=pcm.length/2
    chunks.push(pcm)
  },()=>assert.fail('WebRTC DSP failed'))
  for(let frame=0;frame<length;frame+=3200){
    capture.microphone(frame,mic.subarray(frame*2,(frame+3200)*2))
    capture.system(frame,remote.subarray(frame*2,(frame+3200)*2))
  }
  capture.finish()
  const cleaned=Buffer.concat(chunks)
  assert.equal(cleaned.length,mic.length)
  assert.deepEqual(cleaned,Buffer.concat(streamed))
  assert.deepEqual(remote,originalRemote)
  const farBefore=Math.abs(projection(mic,echo,RATE*8,RATE*12))
  const farAfter=Math.abs(projection(cleaned,echo,RATE*8,RATE*12))
  const nearBefore=projection(mic,near,RATE*8,RATE*12)
  const nearAfter=projection(cleaned,near,RATE*8,RATE*12)
  assert(farAfter<farBefore*0.25,`echo residual ${farAfter/farBefore}`)
  assert(nearAfter>nearBefore*0.6,`near-end retained ${nearAfter/nearBefore}`)
})

test('DSP 故障时继续原样保存麦克风，暂停尾段可写入，续录时间不重叠',()=>{
  const packet=toPcm(waveform(1600,101))
  const seen:{frame:number;pcm:Buffer}[]=[]
  let warnings=0
  const capture=new EchoCapture(()=>{throw Error('unavailable')},()=>{},(frame,pcm)=>seen.push({frame,pcm}),()=>warnings++)
  capture.microphone(100,packet)
  capture.finish()
  capture.system(1900,packet)
  capture.microphone(1900,packet)
  capture.finish()
  assert.deepEqual(seen,[{frame:100,pcm:packet},{frame:1900,pcm:packet}])
  assert.equal(warnings,1)
})
