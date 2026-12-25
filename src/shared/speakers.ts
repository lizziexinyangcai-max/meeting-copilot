import type { InsightEvidence, Segment, SummaryVersion } from './types.ts'
import { summaryText } from './transcript.ts'

export function speakerLabels(segments:Segment[]) {
  const groups=new Map<string,number>()
  const reserved=new Set(segments.flatMap(({speaker})=>speaker?.local==='matched'?[Number(speaker.voice?.split(':')[1])]:[]))
  let next=1
  const labels=new Map<string,string>()
  const names=new Map<string,Set<string>>()
  const keyFor=(segment:Segment)=>segment.speaker?.voice??[segment.source,segment.speaker?.groupStartMs,segment.speaker?.id].join(':')
  for(const segment of segments){
    if(!segment.speaker||!segment.speakerName)continue
    if(segment.speaker.local&&!segment.speaker.voice)continue
    const key=keyFor(segment)
    const saved=names.get(key)??new Set<string>()
    saved.add(segment.speakerName)
    names.set(key,saved)
  }
  for(const segment of segments) {
    if(!segment.speaker){if(segment.speakerName)labels.set(segment.id,segment.speakerName);continue}
    if(segment.speaker.local&&!segment.speaker.voice){
      if(segment.speakerName)labels.set(segment.id,segment.speakerName)
      continue
    }
    const key=keyFor(segment)
    if(!groups.has(key)){
      if(segment.speaker.local==='matched')groups.set(key,Number(segment.speaker.voice?.split(':')[1]))
      else {
        while(reserved.has(next))next++
        groups.set(key,next++)
      }
    }
    const saved=names.get(key)
    const number=groups.get(key)
    labels.set(segment.id,segment.speakerName||(saved?.size===1?[...saved][0]:'发言人 '+number))
  }
  return labels
}

// Reconcile cached summaries with corrected evidence without invoking an LLM.
export function statementSpeaker(evidence:InsightEvidence[],labels:Map<string,string>,original:string){
  const names=new Set(evidence.map(e=>labels.get(e.segmentId)))
  if(names.has(undefined))return original.includes('未识别')?original:'发言人待确认'
  return names.size===1?[...names][0]!:names.size>1?'多位发言人':original
}

// Group only within one two-minute window. Recompute after speaker corrections.
export function summaryParagraphs(statements:SummaryVersion['statements'],labels:Map<string,string>){
  const rows:SummaryVersion['statements']=[]
  let previous:string|undefined
  for(const item of statements){
    if(!item.evidence.length)continue
    const speaker=statementSpeaker(item.evidence,labels,item.speaker)
    const identified=item.evidence.every(ref=>labels.get(ref.segmentId)===speaker)
    const text=summaryText(item.text,item.speaker)||item.text
    const last=rows.at(-1)
    if(last&&identified&&previous===speaker){
      const separator=/[。！？!?…，,；;：:]$/.test(last.text)?'':last.text.endsWith('.')?' ':'。'
      last.text+=separator+text
      for(const ref of item.evidence){
        if(!last.evidence.some(saved=>saved.segmentId===ref.segmentId))last.evidence.push(ref)
      }
    }else{
      rows.push({speaker,text,evidence:[...item.evidence]})
    }
    previous=identified?speaker:undefined
  }
  return rows
}
