import { useMemo, useState } from 'react'
import { speakerLabels, summaryParagraphs } from '../shared/speakers'
import { ArrowUpRight, AudioLines, ListChecks, Sparkles } from 'lucide-react'
import type { InsightEvidence, InsightQuestion, InsightRuntime, MeetingDetail, ModelDestination } from '../shared/types'
import { reviewSections, visibleQuestions } from '../shared/diligence'
import { browserEdition } from '../web/client'
import { clock, Empty, go, Modal, sourceName, type Seek } from './base'

export const stoppedInsights:InsightRuntime={enabled:false,phase:'waiting'}
const time=(iso:string)=>new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(new Date(iso))

function Reference({item,seek}: {item:InsightEvidence;seek:Seek}) {
  return <button className="insight-time" type="button"
    title={sourceName[item.source]+' · '+clock(item.startMs)+' · 回听'}
    onClick={()=>seek(item.startMs,item.source)}>{clock(item.startMs)}</button>
}

interface LiveProps {detail:MeetingDetail;runtime:InsightRuntime;seek:Seek}

export function LiveSummary({detail,runtime,seek,destination,onEnable,onDisable,onRetry,onQuestions,embedded=false}:LiveProps & {
  destination?:ModelDestination;onEnable:(token?:string)=>Promise<void>;onDisable:()=>Promise<void>;onRetry:()=>Promise<void>;onQuestions:()=>void;embedded?:boolean
}) {
  const [consent,setConsent]=useState(false)
  const [pending,setPending]=useState(false)
  const [scope,setScope]=useState<{token:string;labels:string[]}>()
  const [share,setShare]=useState(false)
  const current=runtime.preview??detail.insights
  const labels=useMemo(()=>speakerLabels(detail.segments),[detail.segments])
  const versions=(current.versions??[]).filter(item=>item.statements.length)
  const latest=versions.at(-1)?.updatedAt??(current.topics.length?current.updatedAt:null)
  const progress=runtime.phase==='streaming'
  const privateMode=detail.meeting.privateMode
  const accept=async()=>{
    setPending(true)
    try {await onEnable(share?scope?.token:undefined);setConsent(false)} catch {} finally {setPending(false)}
  }
  const reviewConsent=(materials:boolean)=>{
    setConsent(true);setScope(undefined);setShare(materials)
    if(!browserEdition)void go('materials:consent',detail.meeting.id).then(setScope).catch(()=>{})
  }
  return <div className={'live-summary'+(embedded?' compact-summary':'')}>
    <div className="insight-heading">
      <div>{!embedded&&<h2>核心摘要</h2>}
        <span className="insight-state" role="status" title={latest?'更新于 '+time(latest):undefined}>{progress?'正在更新实时分析':runtime.phase==='error'?'更新中断':
          versions.length?'每两分钟一组 · 点击发言人回听':latest?'历史摘要':runtime.enabled?'等待首段摘要':'实时分析未开启'}</span>
      </div>
      <div className="inline-actions">
        <button className="button compact" onClick={onQuestions}>尽调问题 <ArrowUpRight size={14}/></button>
        {!browserEdition&&runtime.enabled&&<button className="button compact" disabled={progress} onClick={()=>void onRetry()}>立即分析</button>}
        {!browserEdition&&runtime.enabled&&<button className="button compact" onClick={()=>reviewConsent(true)}>使用会议材料</button>}
        <button className={'button compact '+(runtime.enabled?'':'primary')} disabled={privateMode||pending}
          onClick={()=>{
            if(runtime.enabled){void onDisable();return}
            reviewConsent(false)
          }}>
          {runtime.enabled?'停止分析':<><Sparkles size={15}/>启用实时分析</>}</button>
      </div>
    </div>
    {runtime.phase==='error'&&<div className="insight-error" role="alert"><span>{runtime.message}</span>
      <button className="text-button" onClick={()=>void onRetry()}>重试</button></div>}
    {versions.length>0&&<div className="summary-versions" aria-label="每两分钟的发言摘要，点击发言人回听">
      {[...versions].reverse().map(version=><article className="summary-version" key={version.startMs}
        aria-label={clock(version.startMs)+' 至 '+clock(version.endMs)}>
        {summaryParagraphs(version.statements,labels).map(({speaker,text,evidence},i)=>{
          const first=evidence[0]
          return <div className="summary-line" key={first.segmentId+':'+i}>
            <button type="button" className="summary-name" onClick={()=>seek(first.startMs,first.source)}
              title={'回听 '+clock(first.startMs)+' · '+sourceName[first.source]}>{speaker}</button>
            {text}
            {evidence.length>1&&<details className="summary-links">
              <summary title="更多原文" aria-label="更多原文">···</summary>
              <div className="insight-evidence">{evidence.slice(1).map(item=><Reference key={item.segmentId} item={item} seek={seek}/>)}</div>
            </details>}
          </div>
        })}
      </article>)}
    </div>}
    {current.topics.length>0&&<details className="legacy-summary" open={!versions.length}>
      <summary>历史主题摘要</summary>
      <div className="insight-topics" aria-label="历史主题摘要">
      {current.topics.map(topic=><article className="insight-topic" key={topic.id}>
        <Reference item={topic.evidence[0]} seek={seek}/>
        <div className="insight-topic-text"><p><strong>{topic.title}</strong> {topic.text}</p>
          {topic.evidence.length>1&&<div className="insight-evidence" aria-label="更多原文">
            {topic.evidence.slice(1,4).map(item=><Reference key={item.segmentId} item={item} seek={seek}/>)}
          </div>}
        </div>
      </article>)}
      </div>
    </details>}
    {!versions.length&&!current.topics.length&&<Empty icon={<AudioLines size={23}/>} title={runtime.enabled?'等待首段摘要':'还没有实时摘要'}>
      {privateMode?'敏感会议已关闭云端分析。':'每两分钟归纳各位发言人的要点。录音结束时，最后不足两分钟的内容也会整理。'}
    </Empty>}
    {consent&&<Modal title="启用实时分析" onClose={()=>{if(!pending)setConsent(false)}}>
      <div className="form-body"><p className="muted">允许发送本场已定稿的逐字稿、会议基本信息、已有摘要和尽调问题。{destination?'目标为 '+destination.model+'（'+destination.baseUrl+'）。':'发送到设置中的问答模型。'}</p>
        {!!scope?.labels.length&&destination&&<><label className="check"><input type="checkbox" checked={share} onChange={e=>setShare(e.target.checked)}/>也允许发送本场已确认范围内的相关资料片段</label>
          <ul>{scope.labels.map(label=><li key={label}>{label}</li>)}</ul></>}
      </div>
      <footer className="modal-actions"><button className="button" disabled={pending} onClick={()=>setConsent(false)}>取消</button>
        <button className="button primary" disabled={pending||share&&!scope?.labels.length} onClick={()=>void accept()}>{pending?'正在启用…':'允许并启用'}</button></footer>
    </Modal>}
  </div>
}

function Question({item,seek,onFeedback}: {item:InsightQuestion;seek:Seek;onFeedback?:(id:string,status:'answered'|'dismissed')=>void}) {
  return <article className={'insight-question '+item.status}>
    {item.status!=='open'&&<small className="question-state">{item.status==='answered'?'已回答':'已撤下'}</small>}
    <h3>{item.question}</h3>{item.reason&&<p>{item.reason}</p>}
    <div className="insight-evidence" aria-label="原文依据">
      {item.evidence.slice(0,4).map(ref=><Reference item={ref} seek={seek} key={ref.segmentId}/>)}
      {item.materials?.map(ref=><details key={ref.id}><summary>{ref.name} · {ref.location}</summary><p>{ref.text}</p></details>)}
    </div>
    {item.status==='open'&&onFeedback&&<div className="inline-actions"><button className="text-button" onClick={()=>onFeedback(item.id,'answered')}>标为已回答</button>
      <button className="text-button" onClick={()=>onFeedback(item.id,'dismissed')}>不再建议</button></div>}
  </article>
}

export function DiligenceQuestions({detail,runtime,seek,onSummary,onFeedback}:LiveProps & {onSummary:()=>void;onFeedback?:(id:string,action:'answered'|'dismissed')=>void}) {
  const checks=reviewSections(detail.documents.find(item=>item.mode!=='summary')?.content??'')
  const questions=visibleQuestions(runtime.preview??detail.insights,checks,detail.meeting.agenda)
  const open=questions.filter(item=>item.status==='open').reverse()
  const closed=questions.filter(item=>item.status!=='open').reverse()
  return <div className="diligence-pane">
    <div className="diligence-header"><h2>建议追问</h2>{open.length>0&&<span>{open.length} 条</span>}</div>
    {!open.length&&<Empty icon={<ListChecks size={22}/>} title={questions.length?'暂无待追问':'还没有尽调问题'}
      action={!runtime.enabled&&!detail.meeting.privateMode?<button className="button compact" onClick={onSummary}>前往核心摘要</button>:undefined}>
      {runtime.enabled?'有新的信息缺口时，问题会出现在这里。':!questions.length?'开启实时分析后，追问建议会随讨论更新。':undefined}
    </Empty>}
    {open.map(item=><Question item={item} seek={seek} key={item.id} onFeedback={onFeedback}/>)}
    {closed.length>0&&<details className="question-history">
      <summary>已回答或撤下（{closed.length}）</summary>{closed.map(item=><Question item={item} seek={seek} key={item.id}/>)}
    </details>}
  </div>
}
