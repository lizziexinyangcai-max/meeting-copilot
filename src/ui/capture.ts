import {displayOptions,recordingContextOptions} from '../shared/capture-policy'
import type { ChunkInput, Mode, Source } from '../shared/types'
import { go } from './base'
import { windowsDesktop } from '../web/client'

type Ack = 'pause' | 'resume' | 'stop'
interface Message {
  tracks?: Partial<Record<Source,Int16Array>>
  startFrame?: number
  levels?: Partial<Record<Source,number>>
  frames?: number
  ack?: Ack
  packet?: Int16Array
  streamFrame?: number
  streamSource?:Source
}

type CaptureTracks = Partial<Record<'mic'|'system',MediaStreamTrack>>
export interface CaptureInput {tracks:CaptureTracks; stop:()=>void}

export async function captureInput(mode:Mode, device:string, web:boolean):Promise<CaptureInput> {
  const tracks:CaptureTracks={}
  const streams:MediaStream[]=[]
  const stop=()=>streams.forEach(stream=>stream.getTracks().forEach(track=>track.stop()))
  let requesting:'mic'|'system'='mic'
  try{
    if(mode!=='mic'){
      requesting='system'
      if((!web&&!windowsDesktop)||!navigator.mediaDevices?.getDisplayMedia)throw Error('此浏览器无法共享标签页音频。请使用 Chrome 或 Edge。')
      const options=displayOptions(windowsDesktop)
      const shared=await navigator.mediaDevices.getDisplayMedia(options)
      streams.push(shared)
      // Chromium requires a video request for desktop loopback. Never connect or persist its frames.
      if(windowsDesktop)for(const video of shared.getVideoTracks())video.stop()
      const [track]=shared.getAudioTracks()
      if(windowsDesktop&&!track)throw Error('没有收到系统声音。请在 Windows 声音设置中检查默认输出设备。')
      if(!track)throw Error('这次共享没有音频。请选择播放会议的标签页，并勾选「分享音频」。')
      if(windowsDesktop){
        const settings=track.getSettings() as MediaTrackSettings & {suppressLocalAudioPlayback?:boolean}
        if(settings.suppressLocalAudioPlayback===true)throw Error('系统采集会静音本机播放，已释放音源。请检查 Windows 声音设置。')
      }
      tracks.system=track
    }
    if(mode!=='system'){
      requesting='mic'
      const mic=await navigator.mediaDevices.getUserMedia({audio:{
        ...(device?{deviceId:{exact:device}}:{}),echoCancellation:false,noiseSuppression:false,autoGainControl:false,
      }})
      streams.push(mic)
      tracks.mic=mic.getAudioTracks()[0]
    }
    return {tracks,stop}
  }catch(error){
    stop()
    if(error instanceof DOMException && error.name==='NotAllowedError'){
      if(windowsDesktop)throw Error(requesting==='system'?'系统音频未连接。请检查默认输出设备并重新点击开始录音。':'请在 Windows 设置中允许桌面应用访问麦克风。')
      throw Error(requesting==='system'?'浏览器未获得音频共享授权。请重新选择会议标签页并分享音频。':
        web?'浏览器未获得麦克风权限。请在地址栏的网站权限中允许麦克风。':'麦克风权限不足。请在 macOS 系统设置中授权。')
    }
    throw error
  }
}

export class MicCapture {
  private pending:Promise<void>=Promise.resolve()
  private packets:Promise<void>=Promise.resolve()
  private acks=new Map<Ack,()=>void>()
  private closed=false
  private constructor(
    private context:AudioContext, private input:CaptureInput, private worklet:AudioWorkletNode,
    private meetingId:string, private offset:number,
    private update:(frames:number,levels:Partial<Record<Source,number>>)=>void,
    private fail:(message:string)=>void,
  ) {
    worklet.port.onmessage=({data}:MessageEvent<Message>)=>{
      if(data.packet && data.streamFrame!==undefined){
        const packet=data.packet.buffer as ArrayBuffer, frame=data.streamFrame, source=data.streamSource ?? 'mic'
        this.packets=this.packets.then(()=>go('capture:stream',this.meetingId,frame,packet,source)).catch(()=>{
          if(!this.closed&&windowsDesktop&&this.input.tracks.mic&&this.input.tracks.system)this.fail('双音源处理连接中断，已保存的分段仍可回听。')
        })
      }
      if(data.tracks&&data.startFrame!==undefined){
        const tracks=Object.fromEntries(Object.entries(data.tracks).map(([source,pcm])=>[source,pcm.buffer as ArrayBuffer]))
        const body:ChunkInput={startFrame:data.startFrame,tracks}
        this.pending=this.pending.then(()=>go('capture:write',this.meetingId,body)).catch(err=>{if(!this.closed)this.fail(String(err.message||err))})
      }
      if(data.levels&&data.frames!==undefined)this.update(this.offset+data.frames,data.levels)
      if(data.ack)this.acks.get(data.ack)?.()
    }
    for(const [source,track] of Object.entries(input.tracks))track.onended=()=>{
      if(!this.closed)this.fail(source==='system'?'音频共享已结束，已保存的录音仍可回听。':'麦克风已断开，已保存的录音仍可回听。')
    }
  }

  static async start(id:string,input:CaptureInput,offset:number,streaming:boolean,
    update:(frames:number,levels:Partial<Record<Source,number>>)=>void, fail:(message:string)=>void) {
    let context:AudioContext|undefined
    try {
      const sources=Object.keys(input.tracks)
      if(!sources.length)throw Error('没有可用的音轨。')
      context=new AudioContext(recordingContextOptions(windowsDesktop))
      if(context.sampleRate!==16000)throw Error('此设备无法创建 16 kHz 录音流。')
      await context.audioWorklet.addModule(new URL('./recorder.js',document.baseURI).href)
      const recorder=new AudioWorkletNode(context,'pcm-recorder',{numberOfInputs:2,numberOfOutputs:1,processorOptions:{sources,streaming}})
      const mute=context.createGain()
      mute.gain.value=0
      for(const [source,track] of Object.entries(input.tracks)){
        if(track.readyState!=='live')throw Error('所选音源已断开。')
        context.createMediaStreamSource(new MediaStream([track])).connect(recorder,0,source==='mic'?0:1)
      }
      recorder.connect(mute).connect(context.destination)
      await context.resume()
      if(context.state!=='running')throw Error('浏览器音频处理未启动。')
      return new MicCapture(context,input,recorder,id,offset,update,fail)
    } catch(err){
      input.stop()
      await context?.close().catch(()=>{})
      throw err
    }
  }
  async command(command:Ack){
    await new Promise<void>((resolve,reject)=>{
      const timer=setTimeout(()=>{this.acks.delete(command);reject(Error('等待音源响应超时。'))},3500)
      this.acks.set(command,()=>{clearTimeout(timer);this.acks.delete(command);resolve()})
      this.worklet.port.postMessage({command})
    })
    if(command!=='resume')await Promise.all([this.pending,this.packets])
  }
  close(){
    if(this.closed)return
    this.closed=true
    this.input.stop()
    this.worklet.disconnect()
    this.worklet.port.close()
    void this.context.close().catch(()=>{})
  }
}
