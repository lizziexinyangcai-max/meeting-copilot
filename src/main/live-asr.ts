import { createHash } from 'node:crypto'
import type { AppEvent, Segment, Source } from '../shared/types.ts'
import type { Store } from './database.ts'
import type { AsrProvider, LiveAsrSession } from './providers.ts'
import { msOf, RATE } from './audio.ts'

type Track = {
  wire:LiveAsrSession; source:Source; start:number; end:number
  socketDone:boolean; stopped:boolean; operation:string; candidates:Segment[]
}
const label: Record<Source,string> = {mic:'麦克风',system:'系统音频',import:'导入音频'}

export class LiveTranscription {
  private controller = new AbortController()
  private active = new Map<Source,Track>()
  private open = new Set<Track>()
  private durableFrames = new Map<Source,number>()
  private cooldown = new Map<Source,number>()

  constructor(private store:Store, private id:string, private provider:AsrProvider, private emit:(event:AppEvent)=>void,private changedSpeakers?:()=>void) {}

  send(source:Source, start:number, pcm:Buffer) {
    if (this.controller.signal.aborted) return
    let track = this.active.get(source)
    if (track && (track.end !== start || start-track.start>=RATE*300)){
      this.close(track)
      track=undefined
    }
    if (!track) {
      if ((this.cooldown.get(source) ?? 0) > Date.now()) return
      track=this.connect(source,start)
      if (!track) return
    }
    track.end=start+pcm.length/2
    track.wire.send(pcm)
  }

  durable(source:Source, end:number) {
    this.durableFrames.set(source,end)
    for (const track of this.open) if (track.source===source) this.checkpoint(track)
  }

  pause() {
    for(const track of this.active.values()) this.close(track)
  }

  async finish() {
    this.pause()
    await Promise.allSettled([...this.open].map(track=>track.wire.done))
    for(const track of this.open) this.checkpoint(track)
    this.open.clear()
  }

  cancel() {
    this.controller.abort()
    for (const track of this.open) this.activity(track.operation)
    this.active.clear()
    this.open.clear()
  }

  private activity(operation:string,message?:string,delta?:string) {
    this.emit({kind:'activity',meetingId:this.id,operation,message,delta})
  }

  private connect(source:Source,start:number) {
    const operation=`asr:live:${source}:${start}`
    let track:Track
    try {
      const wire=this.provider.openLive!({
        words:this.store.terms(this.store.get(this.id).project), signal:this.controller.signal,
        onPartial:text=>this.activity(operation,'临时识别 · '+label[source],text),
        onFinal:({text,start:begin,end,speakerId})=>{
          if(this.controller.signal.aborted)return
          const min=msOf(track.start), max=msOf(track.end)
          if (max<=min) return
          const startMs=Math.min(max-1,min+Math.max(0,Math.round((begin ?? 0)*1000)))
          const endMs=Math.max(startMs+1,Math.min(max,end===undefined?max:min+Math.round(end*1000)))
          const id=createHash('sha1').update(operation+':'+startMs).digest('hex').slice(0,16)
          track.candidates.push({id,source,startMs,endMs,raw:text,corrected:null,confidence:null,starred:false,
            ...(this.changedSpeakers?{speaker:{id:speakerId??'',groupStartMs:min,local:'pending' as const}}:
              speakerId!==undefined ? {speaker:{id:speakerId,groupStartMs:min}} : {})})
          this.checkpoint(track)
        },
      })
      track={wire,source,start,end:start,candidates:[],socketDone:false,stopped:false,operation}
      this.active.set(source,track)
      this.open.add(track)
      this.activity(operation,'正在连接豆包 · '+label[source])
      void wire.done.then(()=>{
        if(this.controller.signal.aborted)return
        track.socketDone=true
        this.checkpoint(track)
        this.activity(operation)
      }).catch(error=>{
        if(this.controller.signal.aborted)return
        if(this.active.get(source)===track)this.active.delete(source)
        this.checkpoint(track)
        // Keep confirmed results that still await the next local audio commit.
        track.stopped=true
        if(!track.candidates.length)this.open.delete(track)
        this.failed(source,error)
        this.activity(operation)
      })
      return track
    } catch(error) {
      this.failed(source,error)
    }
  }

  private failed(source:Source,error:unknown) {
    const message=error instanceof Error ? error.message : '豆包实时转写中断。'
    this.cooldown.set(source,Date.now()+(/API Key|额度/.test(message) ? 60000 : 5000))
    this.store.warning(this.id,message+' 本地录音继续保存。')
    this.emit({kind:'changed',meetingId:this.id})
  }

  private close(track:Track) {
    if(this.active.get(track.source)===track)this.active.delete(track.source)
    void track.wire.stop().catch(()=>{})
  }

  private checkpoint(track:Track) {
    if(this.controller.signal.aborted)return
    const durable = this.durableFrames.get(track.source) ?? 0
    const limit = msOf(durable)
    let changed = false
    track.candidates = track.candidates.filter(segment=>{
      if(segment.endMs > limit)return true
      changed=this.store.appendLiveSegment(this.id,track.operation.slice(4),segment)||changed
      return false
    })
    if (track.socketDone && durable>=track.end && track.end>track.start) {
      this.store.closeLiveScope(this.id,track.operation.slice(4),`${track.source}:${track.start}:${track.end}`)
      this.open.delete(track)
    } else if(track.stopped && !track.candidates.length) this.open.delete(track)
    if(changed){this.emit({kind:'changed',meetingId:this.id});this.changedSpeakers?.()}
  }
}
