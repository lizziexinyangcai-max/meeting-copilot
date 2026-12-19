import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { fork, type ChildProcess } from 'node:child_process'
import type { Store } from './database.ts'
import type { Segment } from '../shared/types.ts'
import { RATE } from './audio.ts'
import { VoiceMatcher } from './speaker-match.ts'
import type { Embedding, VoiceEntry } from './speaker-voice.ts'

type State={
  matcher:VoiceMatcher;processed:Set<string>;dirty:boolean;running:Promise<void>|null
  child?:ChildProcess;idle?:NodeJS.Timeout;expire?:NodeJS.Timeout
  uncertain:Map<string,{part:Segment;embedding:Embedding}>
}

class InsufficientAudio extends Error {}

export class SpeakerJobs {
  private state=new Map<string,State>()
  readonly enabled=existsSync(join(__dirname,'speaker-model.onnx'))
  constructor(private store:Store,private root:string,private onChange:(id:string)=>void){}

  running(id:string){return !!this.state.get(id)?.running}

  refresh(id:string,rebuild=false):Promise<void>{
    if(!this.enabled)return Promise.reject(Error('此版本未安装本机音色模型。请先运行 npm run setup:speakers 并重新构建。'))
    let state=this.state.get(id)
    if(rebuild&&state?.running)return state.running.then(()=>this.refresh(id,true))
    if(rebuild||!state){
      this.forget(id)
      state={matcher:new VoiceMatcher(),processed:new Set(),dirty:false,running:null,uncertain:new Map()}
      this.state.set(id,state)
    }
    state.dirty=true
    clearTimeout(state.idle)
    clearTimeout(state.expire)
    return state.running??=this.run(id,state,rebuild).catch(error=>{
      if(this.state.get(id)!==state)return
      this.forget(id)
      if(error instanceof InsufficientAudio)throw error
      throw Error('本机音色分析中断。录音和文字已保留，请在逐字稿中重新区分发言人。')
    }).finally(()=>{
      state.running=null
      if(this.state.get(id)!==state)return
      state.idle=setTimeout(()=>{state.child?.kill();state.child=undefined},30000).unref()
      state.expire=setTimeout(()=>this.forget(id),600000).unref()
    })
  }
  forget(id:string){
    const state=this.state.get(id)
    if(!state)return
    this.state.delete(id)
    clearTimeout(state.idle)
    clearTimeout(state.expire)
    state.child?.kill()
  }
  clear(){for(const id of this.state.keys())this.forget(id)}

  private extract(state:State,entries:VoiceEntry[]){
    const child=state.child??=fork(join(__dirname,'speaker-voice.cjs'),[],{
      windowsHide:true,execArgv:[],env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},stdio:['ignore','ignore','ignore','ipc'],
    })
    return new Promise<(Embedding|null)[]>((resolve,reject)=>{
      const timer=setTimeout(()=>fail(),60000)
      function cleanup(){
        clearTimeout(timer)
        child.off('error',fail)
        child.off('exit',fail)
        child.off('message',receive)
      }
      function fail(){cleanup();reject(Error('音色模型没有返回结果。'))}
      function receive(data:unknown){
        if(!Array.isArray(data)||data.length!==entries.length)return fail()
        cleanup()
        resolve(data)
      }
      child.once('message',receive)
      child.once('error',fail)
      child.once('exit',fail)
      child.send({root:this.root,entries},err=>{if(err)fail()})
    })
  }

  private async run(id:string,state:State,rebuild:boolean){
    while(state.dirty&&this.state.get(id)===state){
      state.dirty=false
      const all=this.store.segments(id)
      if(!rebuild)state.matcher.reserve(all)
      const segments=all.filter(part=>!state.processed.has(part.id))
      if(!segments.length)continue
      const audio=this.store.audio(id)
      const answers=new Map<string,{part:Segment;voice?:string}>()
      for(let index=0;index<segments.length;index+=16){
        const batch=segments.slice(index,index+16)
        const entries=batch.map(segment=>{
          const first=Math.max(0,Math.round(segment.startMs*RATE/1000))
          const end=Math.min(first+RATE*9,Math.round(segment.endMs*RATE/1000))
          return {first,end,chunks:audio.filter(c=>c.source===segment.source&&c.startFrame<end&&c.startFrame+c.frames>first)}
        })
        const vectors=await this.extract(state,entries)
        if(this.state.get(id)!==state)return
        for(const [at,part] of batch.entries()){
          const embedding=vectors[at]
          const voice=state.matcher.identify(part,embedding,rebuild?'rebuild':'live')
          if(!voice&&embedding)state.uncertain.set(part.id,{part,embedding})
          answers.set(part.id,{part,voice})
          state.processed.add(part.id)
        }
      }
      // Revisit a brief introduction when a longer turn has established a profile.
      for(const [key,{part,embedding}] of state.uncertain){
        const voice=state.matcher.identify(part,embedding,'review')
        if(voice){
          answers.set(key,{part,voice})
          state.uncertain.delete(key)
        }else if(state.uncertain.size>64)state.uncertain.delete(key)
      }
      const updates=[...answers.values()]
      if(rebuild&&!updates.some(row=>row.voice))
        throw new InsufficientAudio('没有足够清晰的发言可用于音色比对。已保留原标签。')
      if(this.store.saveVoices(id,updates))this.onChange(id)
      rebuild=false
    }
  }
}
