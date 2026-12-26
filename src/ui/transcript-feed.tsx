import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, AudioLines, Pencil, Star } from 'lucide-react'
import type { Segment, Source } from '../shared/types'
import { speakerLabels } from '../shared/speakers'
import { transcriptText } from '../shared/transcript'
import { clock, Empty, sourceName, type Seek } from './base'

type Props={
  segments:Segment[]
  source:Source|'all'
  activity:Record<string,{message:string;delta:string}>
  privateMode:boolean
  hasAudio:boolean
  seek:Seek
  onEdit:(segment:Segment)=>void
  onStar:(segment:Segment)=>void
}

const Confirmed=memo(function Confirmed({segments,speakers,seek,onEdit,onStar}:
  Pick<Props,'segments'|'seek'|'onEdit'|'onStar'>&{speakers:Map<string,string>}){
  return <>{segments.map(segment=>{
    const speaker=speakers.get(segment.id)??(segment.speaker?.local==='pending'?'辨认中…':segment.speaker?.local==='uncertain'?'待确认':undefined)
    const time=clock(segment.startMs)
    const text=transcriptText(segment)
    return <article className="segment" key={segment.id}>
      <header>
        <button className="timestamp" title={'从 '+time+' 回听'} onClick={()=>seek(segment.startMs,segment.source)}>{time}</button>
        {speaker&&<strong className="speaker-label" title={speaker+' · 可在编辑中修改'}>{speaker}</strong>}
        <span className={'source '+segment.source}>{sourceName[segment.source]}</span>
        <div className="segment-tools">
          <button className="icon" aria-label={'编辑 '+time+' 的发言'} title="编辑文字和发言人" onClick={()=>onEdit(segment)}><Pencil size={13}/></button>
          <button className={'icon segment-star '+(segment.starred?'starred':'')} title={segment.starred?'取消星标':'星标发言'}
            aria-label={'星标发言 '+time} aria-pressed={segment.starred} onClick={()=>onStar(segment)}><Star size={15}/></button>
        </div>
      </header>
      <p>{text}</p>
      {segment.corrected!==null?<small>已校正</small>:segment.confidence!==null&&segment.confidence<0.65&&<small className="confidence">识别不确定，建议回听</small>}
      {segment.translation?.original===text&&<div className="segment-translation" lang="zh-Hans">
        <small>中文译文</small><p>{segment.translation.text}</p>
      </div>}
    </article>
  })}</>
})

// A fresh panel or source filter starts at the latest speech. A reader scrolling
// back owns the viewport until they reach the bottom or explicitly jump there.
export function TranscriptFeed({segments,source,activity,privateMode,hasAudio,seek,onEdit,onStar}:Props){
  const viewport=useRef<HTMLDivElement>(null)
  const content=useRef<HTMLDivElement>(null)
  const following=useRef(true)
  const aligned=useRef({top:0,count:0})
  const [pausedAt,setPausedAt]=useState<number|null>(null)
  const visible=useMemo(()=>source==='all'?segments:segments.filter(s=>s.source===source),[segments,source])
  const speakers=useMemo(()=>speakerLabels(segments),[segments])
  const pending=Object.entries(activity).filter(([key,item])=>{
    const track=/^asr:(?:live:)?(mic|system|import):/.exec(key)?.[1]
    return track&&(source==='all'||track===source)&&item.delta.trim()
  })
  const unread=pausedAt===null?0:Math.max(0,visible.length-pausedAt)
  // A scroll gesture changes scrollTop before the browser delivers its scroll
  // event. Never undo that gesture when a transcript update or resize wins the race.
  const sync=(count:number)=>{
    const el=viewport.current
    if(!following.current||!el||!el.clientHeight)return
    const bottom=el.scrollHeight-el.clientHeight
    if(el.scrollTop+4<Math.min(aligned.current.top,bottom)){
      following.current=false
      setPausedAt(aligned.current.count)
      return
    }
    el.scrollTop=bottom
    aligned.current={top:el.scrollTop,count}
  }
  const resume=()=>{
    following.current=true
    setPausedAt(null)
    aligned.current.top=0
    sync(visible.length)
  }
  useLayoutEffect(()=>sync(visible.length),[visible,activity])
  useLayoutEffect(()=>{
    const el=viewport.current!
    // Changes in partial text, late translations and panel width can all reflow
    // the last line without changing the number of confirmed utterances.
    const observer=new ResizeObserver(()=>sync(aligned.current.count))
    observer.observe(el)
    observer.observe(content.current!)
    return ()=>observer.disconnect()
  },[])
  return <div className="transcript-pane">
    {activity['asr-progress']?.message&&<div className="translation-status" role="status">{activity['asr-progress'].message}</div>}
    <div className="panel-scroll transcript-scroll" ref={viewport} tabIndex={0} role="region" aria-label="逐字稿内容"
      onScroll={e=>{
        const el=e.currentTarget
        const atBottom=el.scrollHeight-el.clientHeight-el.scrollTop<=4
        if(following.current===atBottom)return
        if(atBottom)aligned.current={top:el.scrollTop,count:visible.length}
        following.current=atBottom
        setPausedAt(atBottom?null:visible.length)
      }}>
      <div ref={content} className="transcript-content">
        {!visible.length&&!pending.length&&<Empty icon={<AudioLines size={22}/>} title={source==='all'?'等待转写':'这个音源还没有发言'}>
          {source!=='all'?'切换到「全部音源」查看其他发言。':privateMode?'敏感会议已停用云端转写。':activity['asr-progress']?'正在处理录音，完成后会在这里显示。':hasAudio?'点击上方「重新转写」处理已保存的录音。':'录音时开启实时转写，或导入已有录音。'}
        </Empty>}
        <Confirmed segments={visible} speakers={speakers} seek={seek} onEdit={onEdit} onStar={onStar}/>
        {pending.map(([key,item])=><div className="segment partial" key={key}><small>{item.message}</small><p>{item.delta}</p></div>)}
      </div>
    </div>
    {pausedAt!==null&&<button type="button" className="jump-latest" onClick={resume}>
      <ArrowDown size={14}/>{unread>0&&<span>{unread} 条新发言 · </span>}回到最新
    </button>}
  </div>
}
