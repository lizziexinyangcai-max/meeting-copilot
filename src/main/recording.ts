import type { AppEvent, CaptureState, ChunkInput, Mode, Source } from '../shared/types.ts'
import type { Store } from './database.ts'
import type { AsrProvider } from './providers.ts'
import type { AsrJobs } from './asr.ts'
import { NativeCapture } from './native-capture.ts'
import { EchoCapture, type EchoFactory } from './echo-capture.ts'
import { summaryWindowMs } from '../shared/transcript.ts'
import { CHUNK_FRAMES, commitChunk, diskCheck, msOf, RATE, totalFrames } from './audio.ts'

type Active = CaptureState & {
  live:boolean; stopping:boolean; endFrame:number; committed:Partial<Record<Source,number>>;
  write:Promise<void>; writeError:string; native?:NativeCapture; echo?:EchoCapture
}
const modeSources:Record<Mode,Source[]> = {mic:['mic'],system:['system'],both:['mic','system']}

export class Recording {
  active: Active | null = null
  constructor(
    private store: Store, private audioRoot: string, private binary: string | null, private asr: AsrJobs,
    private emit: (event:AppEvent)=>void, private indicator: (phase?: string)=>void, private createEcho?:EchoFactory,
  ) {}

  async prepare(id: string, mode: Mode, provider: AsrProvider|undefined, device: string, removeEcho=true): Promise<CaptureState> {
    if (this.active) throw Error('已有一场会议正在录音。')
    if (!Object.hasOwn(modeSources,mode)) throw Error('请选择有效的录音模式。')
    if (this.asr.isRunning(id)) throw Error('请等待本次重新转写完成。')
    const meeting = this.store.get(id)
    const offsetFrame = Math.max(totalFrames(this.store.audio(id)),Math.round(meeting.durationMs*RATE/1000))
    const rec: Active = {meetingId:id,mode,phase:'starting',offsetFrame,live:!!provider&&!meeting.privateMode,streaming:false,stopping:false,
      endFrame:offsetFrame,committed:{},write:Promise.resolve(),writeError:''}
    this.active = rec
    this.store.warning(id,'')
    this.indicator('starting')
    try {
      await diskCheck(this.audioRoot)
      if (provider && rec.live) rec.streaming=this.asr.beginLive(id,provider)
      if(mode==='both'&&removeEcho&&this.createEcho){
        rec.echo=new EchoCapture(this.createEcho,(frame,pcm)=>{
          this.sendStream(rec,'mic',frame,pcm)
          let peak=0
          for(let i=0;i<pcm.length;i+=2)peak=Math.max(peak,Math.abs(pcm.readInt16LE(i))/32768)
          rec.endFrame=Math.max(rec.endFrame,rec.offsetFrame+frame+pcm.length/2)
          this.emit({kind:'capture',meetingId:id,frames:rec.endFrame,levels:{mic:peak}})
        },(frame,pcm)=>void this.persist(rec,'mic',frame,pcm).catch(()=>{}),()=>{
          this.store.warning(id,'外放回声消除暂不可用，正在继续保留麦克风原声。')
          this.emit({kind:'changed',meetingId:id})
        })
      }
      if(mode!=='mic'&&this.binary){
        rec.native = new NativeCapture(this.binary,event=>{
          if (event.kind === 'stream' && event.source && event.frame !== undefined && event.base64) {
            const pcm=Buffer.from(event.base64,'base64')
            if(!validAudioFrame(event.frame,pcm,RATE*2/5))return
            if(rec.echo&&event.source==='mic')rec.echo.microphone(event.frame,pcm)
            else {
              if(event.source==='system')rec.echo?.system(event.frame,pcm)
              this.sendStream(rec,event.source,event.frame,pcm)
            }
          }
          if (event.kind === 'pcm' && event.source && event.frame !== undefined && event.base64 && !(rec.echo&&event.source==='mic')) {
            void this.persist(rec,event.source,event.frame,Buffer.from(event.base64,'base64')).catch(()=>{})
          }
          if (event.kind === 'level' && event.source && event.frame !== undefined && event.level !== undefined && !(rec.echo&&event.source==='mic')) {
            rec.endFrame = Math.max(rec.endFrame,rec.offsetFrame+event.frame)
            this.emit({kind:'capture',meetingId:id,frames:rec.endFrame,levels:{[event.source]:event.level}})
          }
        },message=>void this.stop(id,message).catch(()=>{}))
        await rec.native.start(mode,device,rec.streaming||!!rec.echo)
        await rec.native.command('resume')
        this.ready(id)
      }
      return {meetingId:id,mode,phase:rec.phase,offsetFrame,streaming:rec.streaming||Boolean(rec.echo&&!rec.native)}
    } catch (err) {
      await this.stop(id,err instanceof Error ? err.message : '启动录音失败。')
      throw err
    }
  }

  ready(id: string) {
    const rec = this.require(id)
    rec.phase = 'recording'
    const meeting = this.store.get(id)
    this.store.update(id,{status:'recording',startedAt:meeting.startedAt || new Date().toISOString()})
    this.indicator('recording')
    this.emit({kind:'changed',meetingId:id})
  }

  async write(id: string, payload: ChunkInput) {
    const rec = this.require(id)
    if (rec.native) throw Error('原生录制不能从浏览器接收样本。')
    const tracks=modeSources[rec.mode].map(source=>{
      const pcm=payload.tracks[source]
      if (!(pcm instanceof ArrayBuffer)) throw Error('未收到完整的录音音轨。')
      return {source,pcm:Buffer.from(pcm)}
    })
    // When echo processing is enabled, the filter commits the microphone packets.
    await Promise.all(tracks.filter(t=>!rec.echo||t.source!=='mic').map(({source,pcm})=>this.persist(rec,source,payload.startFrame,pcm)))
  }

  stream(id:string, frame:number, pcm:ArrayBuffer, source:Source='mic') {
    const rec=this.active
    if (!rec || rec.meetingId!==id || rec.native || !(pcm instanceof ArrayBuffer)||!modeSources[rec.mode].includes(source)) return
    const bytes=Buffer.from(pcm)
    if(!validAudioFrame(frame,bytes,RATE*2/5))return
    if(rec.echo&&source==='mic'){rec.echo.microphone(frame,bytes);return}
    if(source==='system')rec.echo?.system(frame,bytes)
    this.sendStream(rec,source,frame,bytes)
  }

  disableAsr(id:string) {
    const rec=this.active
    if(rec?.meetingId===id) rec.live=false
  }

  private sendStream(rec:Active, source:Source, frame:number, pcm:Buffer) {
    if (this.active!==rec || !rec.live || !rec.streaming || !modeSources[rec.mode].includes(source)
      || !validAudioFrame(frame,pcm,RATE*2/5)) return
    this.asr.send(rec.meetingId,source,rec.offsetFrame+frame,pcm)
  }

  private persist(rec: Active, source: Source, frame: number, pcm: Buffer) {
    if (!modeSources[rec.mode].includes(source) || !validAudioFrame(frame,pcm,CHUNK_FRAMES*2)) return Promise.reject(Error('录音分段格式异常。'))
    const id = rec.meetingId
    const work = rec.write.then(async ()=>{
      if (rec.writeError) return
      const startFrame = rec.offsetFrame+frame
      const frames = pcm.length/2
      if (startFrame < (rec.committed[source] ?? rec.offsetFrame)) throw Error('录音时间戳重叠，已保存的轨道仍可回听。')
      await diskCheck(this.audioRoot)
      const chunk = {meetingId:id,source,startFrame,frames}
      await commitChunk(this.audioRoot,chunk,pcm)
      this.store.addAudio(chunk)
      rec.committed[source] = startFrame+frames
      this.asr.durable(id,source,startFrame+frames)
      rec.endFrame = Math.max(rec.endFrame,startFrame+frames)
      const previousDuration = this.store.get(id).durationMs
      const durationMs = Math.max(previousDuration,msOf(startFrame+frames))
      this.store.update(id,{durationMs})
      if(Math.floor(durationMs/summaryWindowMs)!==Math.floor(previousDuration/summaryWindowMs))this.emit({kind:'changed',meetingId:id})
      if (rec.live && !rec.streaming && !rec.stopping && !this.store.get(id).privateMode) void this.asr.start(id,true,false,rec.offsetFrame).catch(()=>{})
    })
    rec.write = work.catch(error=>{
      rec.writeError = (error as NodeJS.ErrnoException).code === 'ENOSPC' ? '磁盘空间不足。' : error.message || '写入录音失败。'
      if (!rec.stopping) queueMicrotask(()=>void this.stop(id,rec.writeError).catch(()=>{}))
    })
    return work
  }

  async phase(id: string, phase: 'recording' | 'paused') {
    const rec = this.require(id)
    if (rec.phase === 'starting' || rec.stopping) throw Error('录音正在切换状态。')
    if (rec.phase === phase) return
    if (rec.native) await rec.native.command(phase==='paused'?'pause':'resume')
    if (phase==='paused') { rec.echo?.finish(); this.asr.pauseLive(id); await rec.write }
    if (this.active !== rec) throw Error(rec.writeError||'录音已结束。')
    rec.phase = phase
    this.store.update(id,{status:phase})
    this.indicator(phase)
    this.emit({kind:'changed',meetingId:id})
  }

  async stop(id: string, cause = '') {
    const rec = this.active
    if (!rec || rec.meetingId !== id || rec.stopping) return
    rec.stopping = true
    if (rec.native) {
      try { if (rec.phase !== 'starting') await rec.native.command('stop') }
      catch (error) { cause ||= (error as Error).message }
      finally { rec.native.kill() }
    }
    rec.echo?.finish()
    await rec.write
    const meeting = this.store.get(id)
    const durationMs = Math.max(meeting.durationMs,msOf(totalFrames(this.store.audio(id))))
    cause ||= rec.writeError
    const shouldTranscribe = rec.live && totalFrames(this.store.audio(id)) > rec.offsetFrame && !cause && !meeting.privateMode
    this.store.update(id,{durationMs,status:cause?'failed':shouldTranscribe?'processing':durationMs?'review':'new'})
    if (cause) this.store.warning(id,cause)
    else if (!durationMs) this.store.warning(id,'没有收到可保存的音频样本。请检查所选设备和权限。')
    this.active = null
    this.indicator()
    this.emit({kind:'capture',meetingId:id,stopped:true,message:cause})
    this.emit({kind:'changed',meetingId:id})
    if (rec.streaming) void this.asr.finishLive(id,shouldTranscribe,rec.offsetFrame).catch(()=>{})
    else if (shouldTranscribe) void this.asr.start(id,false,false,rec.offsetFrame).catch(()=>{})
  }

  private require(id: string) {
    if (!this.active || this.active.meetingId !== id) throw Error('当前会议没有进行中的录音。')
    return this.active
  }
}

function validAudioFrame(frame:number,pcm:Buffer,maxBytes:number) {
  return Number.isSafeInteger(frame)&&frame>=0&&frame<=RATE*36*3600&&pcm.length>0&&pcm.length%2===0&&pcm.length<=maxBytes
}
