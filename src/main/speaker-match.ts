import type { Segment } from '../shared/types.ts'
import type { Embedding } from './speaker-voice.ts'

type Profile={voice:string;source:Segment['source'];center:number[];count:number}
const dot=(a:number[],b:number[])=>a.reduce((sum,x,i)=>sum+x*b[i],0)

// Only stable meeting-local numbers are persisted. The embeddings stay in RAM.
export class VoiceMatcher {
  private profiles=new Map<string,Profile>()
  private hints=new Map<string,Set<string>>()
  private next=1
  reserve(segments:Segment[]){
    for(const {speaker} of segments){
      if(speaker?.local==='matched'&&speaker.voice?.match(/^local:\d+$/))
        this.next=Math.max(this.next,Number(speaker.voice.slice(6))+1)
    }
  }
  identify(segment:Segment,embedding:Embedding|null,mode:'live'|'rebuild'|'review'='live'){
    const {speaker,source}=segment
    const saved=mode==='live'&&speaker?.local==='matched'?speaker.voice:undefined
    if(!embedding)return saved
    const {vector,speechMs}=embedding
    const key=speaker?.id&&speaker.id!=='-1'?source+':'+speaker.groupStartMs+':'+speaker.id:null
    const hints=key?this.hints.get(key):undefined
    const ranked=[...this.profiles.values()].filter(p=>p.source===source)
      .map(p=>({p,score:dot(p.center,vector)})).sort((a,b)=>b.score-a.score)
    const best=ranked[0]
    const short=speechMs<1100
    const corroborated=best&&hints?.size===1&&hints.has(best.p.voice)
    const threshold=(short?0.56:0.52)-(corroborated?0.055:0)
    let voice=saved
    if(!voice&&best&&best.score>=threshold&&best.score-(ranked[1]?.score??-1)>=0.07)
      voice=best.p.voice
    // Short, mixed or borderline phrases cannot introduce a new person.
    if(!voice&&mode!=='review'&&!short&&(!best||best.score<0.445))
      voice='local:'+this.next++
    if(!voice||mode==='review'||short)return voice
    let profile=this.profiles.get(voice)
    if(!profile){
      profile={voice,source,center:vector,count:1}
      this.profiles.set(voice,profile)
    }else if(dot(profile.center,vector)>=0.52){
      const sum=profile.center.map((x,i)=>x*Math.min(10,profile!.count)+vector[i])
      const norm=Math.hypot(...sum)
      profile.center=sum.map(x=>x/norm)
      profile.count++
    }
    if(key){
      const known=hints??new Set<string>()
      known.add(voice)
      this.hints.set(key,known)
    }
    return voice
  }
}
