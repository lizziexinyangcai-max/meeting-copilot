import { useEffect, useRef, useState } from 'react'
import { Camera, Mic, MonitorSpeaker, Pause, Play, Sparkles, Square } from 'lucide-react'
import type { MeetingDetail, Mode, Source } from '../shared/types'
import { clock, sourceName } from './base'
import { browserEdition, webAudio } from '../web/client'

export type PlaybackRequest={ms:number;source?:Source;index:number}
export function Playback({detail,request,onPosition,onError}:{
  detail:MeetingDetail;request:PlaybackRequest|null;onPosition:(ms:number)=>void;onError:(error:string)=>void;
}) {
  const player=useRef<HTMLAudioElement>(null)
  const pending=useRef<number|null>(null)
  const [choice,setChoice]=useState<Source>()
  const [current,setCurrent]=useState(0)
  const [playing,setPlaying]=useState(false)
  const [speed,setSpeed]=useState(1)
  const [revision,setRevision]=useState(0)
  const source=choice&&detail.sources.includes(choice)?choice:detail.sources[0]
  const active=detail.meeting.status==='recording'||detail.meeting.status==='paused'
  const version=active?'live':detail.meeting.durationMs
  const playbackVersion=String(version)+'-'+revision
  const url=source?(browserEdition?webAudio(detail.meeting.id,source,playbackVersion):`meeting-audio://${detail.meeting.id}/${source}?v=${playbackVersion}`):undefined
  const position=(ms:number)=>{setCurrent(ms);onPosition(ms)}
  const settle=()=>{
    if(pending.current===null||!player.current)return
    const el=player.current,target=pending.current
    pending.current=null
    el.currentTime=Math.min(target/1000,Number.isFinite(el.duration)?el.duration:target/1000)
    position(el.currentTime*1000)
    void el.play().catch(()=>{})
  }
  useEffect(()=>{
    if(!request||!detail.sources.length)return
    const el=player.current, target=request.source&&detail.sources.includes(request.source)?request.source:source
    pending.current=request.ms
    if(target!==source){setChoice(target);return}
    if(active&&el&&Number.isFinite(el.duration)&&request.ms>el.duration*1000-100){setRevision(value=>value+1);return}
    if(el&&el.readyState>0)settle()
  },[request?.index])
  useEffect(()=>{if(player.current)player.current.playbackRate=speed},[speed,url])
  const toggle=()=>{
    const el=player.current
    if(!el)return
    if(!el.paused)el.pause()
    else void el.play().catch(()=>onError('无法播放此音轨，请检查音频文件。'))
  }
  return <div className="playback" aria-label="音频回听">
    <audio ref={player} src={url} preload={source?'metadata':'none'} onLoadedMetadata={settle}
      onPause={()=>setPlaying(false)} onPlay={()=>setPlaying(true)} onEnded={()=>setPlaying(false)}
      onTimeUpdate={e=>position(e.currentTarget.currentTime*1000)}/>
    <button className="icon play-button" disabled={!source} aria-label={playing?'暂停回听':'播放音频'} title={playing?'暂停回听':'播放音频'} onClick={toggle}>{playing?<Pause size={17}/>:<Play size={17}/>}</button>
    <span className="mono playback-time">{clock(current)}<span> / {clock(detail.meeting.durationMs)}</span></span>
    <input aria-label="回听进度" disabled={!source} type="range" min={0} max={Math.max(1,detail.meeting.durationMs)} value={Math.min(current,detail.meeting.durationMs)} onChange={e=>{
      if(player.current&&Number.isFinite(player.current.duration)){
        player.current.currentTime=Math.min(Number(e.target.value)/1000,player.current.duration)
        position(player.current.currentTime*1000)
      }
    }}/>
    <select aria-label="回听音源" value={source??''} disabled={!source} onChange={e=>{
      pending.current=current;setChoice(e.target.value as Source)
    }}><option value="" disabled>音源</option>{detail.sources.map(item=><option key={item} value={item}>{sourceName[item]}</option>)}</select>
    <select aria-label="回听速度" value={speed} disabled={!source} onChange={e=>setSpeed(Number(e.target.value))}>{[.75,1,1.25,1.5,2].map(item=><option key={item} value={item}>{item}×</option>)}</select>
  </div>
}

export interface CaptureUI {id:string;mode:Mode;phase:'starting'|'recording'|'paused';frames:number;levels:Partial<Record<Source,number>>}
export function RecorderBar({capture,busy,title,onStart,onPhase,onStop,onReturn,onTool}:{
  capture:CaptureUI|null;busy:boolean;title:string;onStart?:()=>void;onPhase:()=>void;onStop:()=>void;onReturn:()=>void;onTool?:(tool:'screenshot'|'analyse')=>void
}) {
  const [quiet,setQuiet]=useState<Partial<Record<Source,boolean>>>({})
  const last=useRef<Partial<Record<Source,number>>>({})
  useEffect(()=>{
    last.current={mic:Date.now(),system:Date.now()}
    setQuiet({})
    if(!capture||capture.phase!=='recording')return
    const timer=setInterval(()=>setQuiet({mic:Date.now()-(last.current.mic??0)>8000,system:Date.now()-(last.current.system??0)>8000}),1000)
    return()=>clearInterval(timer)
  },[capture?.id,capture?.phase])
  useEffect(()=>{
    if(capture?.phase!=='recording')return
    for(const source of ['mic','system'] as const)if((capture.levels[source]??0)>.003)last.current[source]=Date.now()
  },[capture?.levels,capture?.phase])
  const sources=capture?.mode==='both'?['mic','system'] as const:capture?[capture.mode]:[]
  return <footer className="recorder-bar">
    {capture?<><button className="record-status" onClick={onReturn} title="返回正在录音的会议">
      <span className={'record-dot '+(capture.phase==='recording'?'pulse':'')}/><span>{capture.phase==='starting'?'连接音源':capture.phase==='paused'?'已暂停':'正在录音'}</span>
      <strong className="mono">{clock(capture.frames*1000/16000)}</strong></button>
      {title&&<span className="record-meeting" title={title}>{title}</span>}
      <div className="meters">{sources.map(source=>{
        const Icon=source==='mic'?Mic:MonitorSpeaker
        const amount=capture.phase==='recording'?Math.min(1,Math.sqrt(capture.levels[source]??0)*1.65):0
        return <div className={'meter '+(quiet[source]?'quiet':'')} key={source} title={sourceName[source]+(quiet[source]?' · 连续 8 秒未检测到声音':'')}>
          <Icon size={15}/><span>{quiet[source]?'静音':sourceName[source]}</span><i><b style={{width:amount*100+'%'}}/></i></div>
      })}</div>
      <div className="rec-actions">
        {onTool&&<><button className="icon" type="button" aria-label="会议截图" title="会议截图" onClick={()=>onTool('screenshot')}><Camera size={16}/></button>
          <button className="icon" type="button" aria-label="手动分析" title="手动分析" onClick={()=>onTool('analyse')}><Sparkles size={16}/></button></>}
        <button className="button compact" disabled={busy||capture.phase==='starting'} onClick={onPhase}>{capture.phase==='paused'?<Play size={15}/>:<Pause size={15}/>}
          {capture.phase==='paused'?'恢复':'暂停'}</button>
        <button className="button compact stop" disabled={busy||capture.phase==='starting'} onClick={onStop}><Square size={14}/>结束录音</button>
      </div></>
    :<><div className="record-status idle"><span className="idle-dot"/><span>录音待命</span><strong className="mono">00:00</strong></div>
      <div className="rec-actions">{onStart&&<button className="button primary" onClick={onStart} disabled={busy}><span className="record-dot"/>开始录音</button>}</div></>}
  </footer>
}
