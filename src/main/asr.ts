import { createHash } from 'node:crypto'
import type { AppEvent, Segment, Source } from '../shared/types.ts'
import { audioSources, distinctImports, chunksWav, msOf, RATE } from './audio.ts'
import type { AudioChunk, Store } from './database.ts'
import type { AsrProvider, Recognition } from './providers.ts'
import { LiveTranscription } from './live-asr.ts'

export function timedSegments(incoming: Recognition[], scope: string, source: Source, first: number, end: number): Segment[] {
  const startMs = msOf(first), endMs = msOf(end)
  return incoming.map((result,index) => {
    const id = createHash('sha1').update(scope+':'+index).digest('hex').slice(0,16)
    const start = Math.max(startMs,Math.min(endMs-1,startMs+Math.round((result.start ?? 0)*1000)))
    const finish = Math.max(start+1,Math.min(endMs,result.end === undefined ? endMs : startMs+Math.round(result.end*1000)))
    return {id,source,startMs:start,endMs:finish,raw:result.text,corrected:null,confidence:result.confidence ?? null,starred:false,
      ...(result.speakerId!==undefined ? {speaker:{id:result.speakerId,groupStartMs:startMs}} : {})}
  })
}

export function hasSignal(pcm: Buffer) {
  let sum = 0
  for (let i=0; i+1<pcm.length; i+=4) sum += pcm.readInt16LE(i)**2
  return pcm.length > 0 && Math.sqrt(sum/Math.ceil(pcm.length/4)) >= 16
}

interface AsrBatch { scope:string; first:number; end:number; chunks:AudioChunk[] }

export function planBatches(parts:AudioChunk[], jobs:{scope:string;status:string}[], source:Source, frames:number, final:boolean, fromFrame=0, boundaries=new Set<number>()) {
  const spans:{first:number;end:number}[]=[]
  for (const part of parts) {
    const last=spans.at(-1)
    const end=part.startFrame+part.frames
    if(end<=fromFrame)continue
    if(last && part.startFrame <= last.end && !boundaries.has(part.startFrame))last.end=Math.max(end,last.end)
    else spans.push({first:Math.max(fromFrame,part.startFrame),end})
  }
  const known=jobs.filter(job=>job.scope.startsWith(source+':')).map(job=>{
    const [,first,end]=job.scope.split(':')
    return {...job,first:Number(first),end:Number(end)}
  }).sort((a,b)=>a.first-b.first)
  const output:AsrBatch[]=[]
  const push=(first:number,end:number,scope=`${source}:${first}:${end}`)=>{
    const chunks=parts.filter(part=>part.startFrame<end && part.startFrame+part.frames>first)
    if(chunks.length)output.push({scope,first,end,chunks})
  }
  for(const item of known)if(item.status==='pending' && item.first>=fromFrame)push(item.first,item.end,item.scope)
  for(const span of spans) {
    let from=span.first
    const split=(end:number,includeTail:boolean)=>{
      while(from+frames<=end){push(from,from+frames);from+=frames}
      if(includeTail && from<end){push(from,end);from=end}
    }
    for(const item of known) {
      if(item.end<=from)continue
      if(item.first>=span.end)break
      split(Math.max(from,item.first),true)
      from=Math.max(from,item.end)
    }
    split(span.end,final || span !== spans.at(-1))
  }
  return output
}

export class AsrJobs {
  private running = new Map<string,{controller:AbortController; draining:boolean; dirty:boolean; promise:Promise<void>}>()
  private live = new Map<string,LiveTranscription>()
  constructor(
    private store: Store, private root: string, private createProvider: () => Promise<AsrProvider>,
    private emit: (event: AppEvent) => void,
    private changedSpeakers?: (id:string)=>void,
  ) {}

  isRunning(id: string) { return this.running.has(id) || this.live.has(id) }
  get busy() { return this.running.size > 0 || this.live.size > 0 }
  cancel(id: string) {
    this.running.get(id)?.controller.abort()
    this.live.get(id)?.cancel()
    this.live.delete(id)
  }

  beginLive(id:string, provider:AsrProvider) {
    if(!provider.openLive)return false
    this.live.set(id,new LiveTranscription(this.store,id,provider,this.emit,this.changedSpeakers?()=>this.changedSpeakers?.(id):undefined))
    return true
  }
  send(id:string,source:Source,frame:number,pcm:Buffer) { this.live.get(id)?.send(source,frame,pcm) }
  durable(id:string,source:Source,end:number) { this.live.get(id)?.durable(source,end) }
  pauseLive(id:string) { this.live.get(id)?.pause() }
  async finishLive(id:string, transcribe:boolean, fromFrame:number) {
    const live=this.live.get(id)
    if(live){
      await live.finish()
      if(this.live.get(id)!==live)return
      this.live.delete(id)
    }
    if(transcribe && !this.store.get(id).privateMode)await this.start(id,false,false,fromFrame)
  }

  start(id: string, live: boolean, rebuild = false, fromFrame = 0, onlySource?:Source,override?:AsrProvider) {
    const existing = this.running.get(id)
    if (existing) {
      existing.draining ||= !live
      existing.dirty = true
      return existing.promise
    }
    const state = {controller:new AbortController(),draining:!live,dirty:false,promise:Promise.resolve()}
    if (!live) {
      this.store.warning(id,'')
      for (const job of this.store.scopes(id)) {
        if(onlySource&&!job.scope.startsWith(onlySource+':'))continue
        if(Number(job.scope.split(':')[1])<fromFrame)continue
        if(job.status!=='done'&&this.store.releaseEmptyScope(id,job.scope))continue
        if(job.status!=='done'||rebuild)this.store.setScopeStatus(id,job.scope,'pending')
      }
    }
    this.running.set(id,state)
    state.promise = this.run(id,state,fromFrame,onlySource,override).finally(()=>this.running.delete(id))
    return state.promise
  }

  private async run(id: string, state: {controller:AbortController;draining:boolean;dirty:boolean}, fromFrame:number,onlySource?:Source,override?:AsrProvider) {
    const signal = state.controller.signal
    let error = ''
    try {
      const provider = override ?? await this.createProvider()
      let imported:AudioChunk[]|undefined
      if(onlySource==='import'&&state.draining){
        const parts=this.store.audio(id,'import')
        this.emit({kind:'activity',meetingId:id,operation:'asr-progress',message:'正在检查已导入的录音…'})
        const unique=await distinctImports(this.root,parts,signal)
        const cutoff=unique.at(-1)
        if(cutoff&&unique.length<parts.length&&!this.store.scopes(id).some(job=>
          job.scope.startsWith('import:')&&Number(job.scope.split(':')[2])>cutoff.startFrame+cutoff.frames)){
          imported=unique
          this.store.warning(id,'发现两份相同的导入录音，只转写第一份，原始文件均已保留。')
        }
      }
      do {
        state.dirty = false
        if (signal.aborted || this.store.get(id).privateMode) break
        const queues = (onlySource?[onlySource]:audioSources).map(source=>({source,work:planBatches(
          imported??this.store.audio(id,source),this.store.scopes(id),source,RATE*(provider.batchSeconds??4),state.draining,fromFrame,
          source==='import'?new Set(this.store.recordingParts(id).map(row=>row.first)):undefined)}))
        const framesTotal=queues.reduce((total,queue)=>total+queue.work.reduce((sum,batch)=>sum+batch.end-batch.first,0),0)
        let framesDone=0,completed=0
        const batches=queues.reduce((n,q)=>n+q.work.length,0)
        const progress=()=>{
          if(!state.draining||!framesTotal)return
          const percent=Math.min(100,Math.floor(framesDone/framesTotal*100))
          this.emit({kind:'activity',meetingId:id,operation:'asr-progress',message:'正在转写 · 已处理 '+percent+'% · '+completed+'/'+batches+' 段'})
        }
        progress()
        await Promise.all(queues.map(async ({source,work})=>{
          for (const {scope,chunks,first:begin,end:stop} of work) {
            if (signal.aborted || (error&&provider.stopOnError) || this.store.get(id).privateMode) break
            const operation = 'asr:'+scope
            try {
              this.store.setScopeStatus(id,scope,'pending')
              const {pcm,wav,first,end} = chunksWav(this.root,chunks,begin,stop)
              const span={source,startMs:msOf(first),endMs:msOf(end)}
              if (!hasSignal(pcm)) {
                this.store.upsertSegments(id,scope,[],span)
                framesDone+=stop-begin;completed++
                progress()
                continue
              }
              this.emit({kind:'activity',meetingId:id,operation,message:'正在转写 '+({mic:'麦克风',system:'系统音频',import:'导入音频'}[source])})
              const recognized = await provider.transcribeFile(wav,{
                task:{id:this.store.fileTask(id,scope),save:requestId=>this.store.saveFileTask(id,scope,requestId)},
                signal, words:this.store.asrTerms(id),
                onPartial:delta=>this.emit({kind:'activity',meetingId:id,operation,message:'临时识别',delta}),
              })
              if (signal.aborted || this.store.get(id).privateMode) break
              const parts=timedSegments(recognized,scope,source,first,end)
              if(this.changedSpeakers)for(const part of parts)part.speaker={id:part.speaker?.id??'',groupStartMs:span.startMs,local:'pending'}
              this.store.upsertSegments(id,scope,parts,span)
              framesDone+=stop-begin;completed++
              progress()
              this.emit({kind:'changed',meetingId:id})
              this.changedSpeakers?.(id)
            } catch (err) {
              if (signal.aborted) break
              error = err instanceof Error ? err.message : '转写失败，请重试。'
              this.store.setScopeStatus(id,scope,'failed')
              this.store.warning(id,'音频已保留。'+error)
              this.emit({kind:'changed',meetingId:id})
              if (provider.stopOnError||/API Key|额度|无法连接|找不到接口/.test(error)) break
            } finally { this.emit({kind:'activity',meetingId:id,operation}) }
          }
        }))
        if (error && (provider.stopOnError||/API Key|额度|无法连接|找不到接口/.test(error))) break
      } while(state.dirty && !signal.aborted)
    } catch (err) { error = err instanceof Error ? err.message : '转写失败，请重试。' }
    this.emit({kind:'activity',meetingId:id,operation:'asr-progress'})
    if (signal.aborted) return
    if (error) this.store.warning(id,'音频已保留。'+error)
    if (this.store.get(id).status === 'processing') this.store.update(id,{status:error?'failed':'review'})
    if(!error&&state.draining){
      try{this.store.learnTerms(id)}catch{this.store.warning(id,'转写已保存，自动学习热词失败。请在逐字稿中手动查看候选热词。')}
    }
    this.emit({kind:'changed',meetingId:id})
    if (error && state.draining) throw Error(error)
  }
}
