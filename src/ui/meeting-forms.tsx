import { useEffect, useRef, useState } from 'react'
import { Upload, X, ArrowUp, ArrowDown, GripVertical, AudioLines, Mic, MonitorSpeaker, ShieldCheck } from 'lucide-react'
import type { AgentPolicy, RecordingChoice, MeetingDetail, MeetingFields, Mode, ModelDestination, Settings, Template } from '../shared/types'
import { useSavedAsr } from './saved-asr'
import { browserEdition, windowsDesktop } from '../web/client'
import { api, clock, type Seek, errorText, go, meetingTypes, Modal, type Notify } from './base'

import {AgendaInput} from './agenda'
import {agendaLines} from '../shared/diligence'

export function MeetingForm({initial,templates,onDismiss,onSubmit,isNew}: {initial:MeetingFields;templates:Template[];onDismiss:()=>void;onSubmit:(fields:MeetingFields)=>Promise<void>;isNew:boolean}) {
  const [fields,setFields]=useState(initial)
  const [draft,setDraft]=useState('')
  const [reading,setReading]=useState(false)
  const [error,setError]=useState('')
  const [pending,setPending]=useState(false)
  const field=(key:keyof MeetingFields,value:string|boolean)=>setFields(current=>({...current,[key]:value}))
  const date=(()=>{const time=new Date(fields.startedAt);return Number.isNaN(time.getTime())?'':new Date(time.getTime()-time.getTimezoneOffset()*60000).toISOString().slice(0,16)})()
  const inputs=[['company','公司名称'],['industry','所属行业'],['project','关联项目'],['location','地点或会议平台'],
    ['interviewee','访谈对象与职位'],['participants','参会人员'],['tags','标签'] ] as const
  return <Modal title={isNew?'新建会议':'编辑会议信息'} onClose={()=>{if(!pending)onDismiss()}} wide>
    <form onSubmit={async e=>{
      e.preventDefault();setPending(true);setError('')
      try{if(!reading)await onSubmit(isNew?{...fields,agenda:agendaLines(draft)}:fields)}catch(err){setError(errorText(err))}finally{setPending(false)}
    }}>
      <div className="form-body">
        <label className="field">会议标题<input autoFocus required value={fields.title} placeholder="例如：创始人访谈" onChange={e=>field('title',e.target.value)}/></label>
        <div className="form-grid">
          <label className="field">会议类型<select value={fields.type} onChange={e=>field('type',e.target.value)}>{meetingTypes.map(type=><option key={type}>{type}</option>)}</select></label>
          <label className="field">会议时间<input type="datetime-local" value={date} onChange={e=>field('startedAt',e.target.value?new Date(e.target.value).toISOString():'')}/></label>
          {inputs.map(([key,label])=><label key={key} className="field">{label}<input value={fields[key]} onChange={e=>field(key,e.target.value)}/></label>)}
          <label className="field">纪要模板<select value={fields.templateId} onChange={e=>field('templateId',e.target.value)}>{templates.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
        </div>
        <label className="field">会议目标<input value={fields.goal??''} onChange={e=>field('goal',e.target.value)}/></label>
        {isNew&&<details className="agenda-create"><summary>会前问题清单 · 输入或导入</summary>
          <AgendaInput value={draft} onChange={setDraft} busy={reading} setBusy={setReading}/>
          <small>创建后可在「尽调问题」用问答模型扩展，随时勾选已问项。</small>
        </details>}
        <label className="field">会议背景<textarea rows={3} value={fields.background} onChange={e=>field('background',e.target.value)}/></label>
        <label className="check"><input type="checkbox" checked={fields.privateMode} onChange={e=>field('privateMode',e.target.checked)}/>敏感会议 · 禁用外部转写和 AI</label>
        {error&&<p className="form-error" role="alert">{error}</p>}
      </div>
      <footer className="modal-actions"><button type="button" className="button" onClick={onDismiss} disabled={pending}>取消</button><button className="button primary" disabled={pending||reading}>{pending?'正在保存…':isNew?'创建会议':'保存'}</button></footer>
    </form>
  </Modal>
}

export function RecordingQueue({meetingId,disabled,setWorking,onSaved,notify,onPending}:{
  meetingId?:string;onPending?:(pending:boolean)=>void;disabled:boolean;setWorking:(value:boolean)=>void;onSaved:(id:string)=>void;notify:Notify
}){
  const [choices,setChoices]=useState<RecordingChoice[]>([])
  const [message,setMessage]=useState('')
  const [progress,setProgress]=useState('')
  const [over,setOver]=useState(false)
  useEffect(()=>{onPending?.(choices.length>0)},[choices.length,onPending])
  const pending=useRef(new Set<string>())
  const dragging=useRef(-1)
  const occupied=useRef(false)
  useEffect(()=>()=>{void go('capture:forget',[...pending.current]).catch(()=>{})},[])
  const pick=async(files?:File[])=>{
    if(disabled||occupied.current)return
    occupied.current=true;setWorking(true);setMessage('')
    try{
      const rows=files?await api.droppedRecordings!(files):await go('capture:pick')
      rows.forEach(row=>pending.current.add(row.token))
      setChoices(previous=>[...previous,...rows])
    }catch(err){setMessage(errorText(err))}
    finally{occupied.current=false;setWorking(false)}
  }
  const move=(from:number,to:number)=>{
    if(disabled||from<0||to<0||to>=choices.length||from===to)return
    const next=choices.slice()
    next.splice(to,0,...next.splice(from,1))
    setChoices(next)
  }
  const save=async()=>{
    if(disabled||!choices.length||occupied.current)return
    occupied.current=true;setWorking(true);setMessage('')
    let id=meetingId,duplicates=0,added=0
    const failed:string[]=[]
    try{
      for(const [i,row] of choices.entries()){
        setProgress('正在导入 '+(i+1)+' / '+choices.length+' · '+row.name)
        try{
          const result=await go('capture:append',id??null,row.token)
          id=result.id
          if(result.duplicate)duplicates++;else added++
        }catch(e){failed.push(row.name+' · '+errorText(e))}
      }
      await go('capture:forget',choices.map(c=>c.token))
      pending.current.clear();setChoices([])
      const report='已保存 '+added+' 段'+(duplicates?'，跳过 '+duplicates+' 段重复录音':'')
      if(failed.length)setMessage(failed.join('；'))
      notify(report+(failed.length?'，失败 '+failed.length+' 段。'+failed[0]:''),!!failed.length)
      if(id&&added+duplicates)onSaved(id)
    }catch(e){setMessage(errorText(e))}
    finally{setWorking(false);setProgress('');occupied.current=false}
  }
  return <section className="recording-queue" aria-label="按顺序合并录音">
    <button type="button" className={'audio-drop'+(over?' over':'')} disabled={disabled} onClick={()=>void pick()}
      onDragOver={e=>{e.preventDefault();if(!disabled&&e.dataTransfer.types.includes('Files'))setOver(true)}}
      onDragLeave={()=>setOver(false)} onDrop={e=>{e.preventDefault();setOver(false);if(e.dataTransfer.files.length)void pick(Array.from(e.dataTransfer.files))}}>
      <Upload size={17}/><strong>{meetingId?'追加录音':'选择录音'}</strong><span>支持多选，也可拖入文件</span>
    </button>
    {!!choices.length&&<>
      <small>按列表顺序{meetingId?'接到末尾':'合并到一场会议'}，拖动调整顺序。保存后再确认转写。</small>
      <ol className="audio-rows">{choices.map((row,i)=><li key={row.token} draggable={!disabled}
        onDragStart={e=>{dragging.current=i;e.dataTransfer.setData('text/plain',String(i))}}
        onDragOver={e=>e.preventDefault()} onDragEnd={()=>{dragging.current=-1}}
        onDrop={e=>{e.preventDefault();move(dragging.current,i);dragging.current=-1}}>
        <GripVertical size={14}/><span>{i+1}</span><strong title={row.name}>{row.name}</strong>
        <small>{(row.bytes/1048576).toFixed(1)} MB</small>
        <button title="上移" disabled={disabled||i===0} onClick={()=>move(i,i-1)}><ArrowUp size={15}/></button>
        <button title="下移" disabled={disabled||i===choices.length-1} onClick={()=>move(i,i+1)}><ArrowDown size={15}/></button>
        <button title="移出列表" disabled={disabled} onClick={()=>{
          pending.current.delete(row.token);void go('capture:forget',[row.token]).catch(()=>{})
          setChoices(choices.filter(c=>c!==row))
        }}><X size={15}/></button>
      </li>)}</ol>
      <button className="button primary save-recordings" disabled={disabled} onClick={()=>void save()}>{progress||'保存到本机 · '+choices.length+' 段'}</button>
    </>}
    {message&&<p role="alert" className="form-error">{message}</p>}
  </section>
}

export function NewRecordingForm({onClose,onSaved,notify}:{onClose:()=>void;onSaved:(id:string)=>void;notify:Notify}){
  const [busy,setBusy]=useState(false)
  return <Modal title="从录音创建会议" onClose={()=>{if(!busy)onClose()}}>
    <div className="form-body">
      <RecordingQueue disabled={busy} setWorking={setBusy} onSaved={onSaved} notify={notify}/>
      <small>以第一份成功导入的文件命名。录音先保存在本机，确认后才发送给转写服务。</small>
    </div>
  </Modal>
}

export function AudioImportForm({detail,seek,settings,progress,notify,onClose,onGenerate}:{
  detail:MeetingDetail;seek:Seek;settings:Settings|null;progress?:string;notify:Notify;onClose:()=>void;onGenerate:()=>void
}){
  const {meeting}=detail
  const [pending,setPending]=useState(false)
  useEffect(()=>{if(pending)setAllowed(false)},[pending])
  const [busy,setBusy]=useState<'import'|'asr'>()
  const [error,setError]=useState('')
  const [allowed,setAllowed]=useState(false)
  const recording=meeting.status==='recording'||meeting.status==='paused'
  const processing=meeting.status==='processing'||busy==='asr'
  const locked=recording||processing||busy==='import'
  const imported=detail.sources.includes('import')
  const previousError=imported&&detail.warning.includes('HTTP 403')
  const wasInterrupted=imported&&detail.warning.includes('进程在录音或处理期间退出')
  const endpoint=settings?.asr
  const {selector,target,isDoubao}=useSavedAsr(settings)
  const destination=target?.destination
  const provider=isDoubao?'豆包':endpoint?.model||'转写服务'
  const canSend=!!endpoint&&!meeting.privateMode&&!settings?.credentialAccess&&
    ((target?.file&&settings?.hasAsrFileKey)||endpoint.hasKey||/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])([:/]|$)/.test(endpoint.baseUrl))
  const blocked=meeting.privateMode?'敏感会议已关闭外部转写。':settings?.credentialAccess==='keychain-unavailable'?'请先在设置中恢复转写凭据的访问权限。':
    settings?.credentialAccess?'请在设置中重试读取转写凭据。':settings?(target?.file?'请先在设置中保存豆包录音文件 API Key。':'请先在设置中保存实时转写 API Key。'):'正在读取转写设置…'
  const act=async(action:'save'|'import-transcribe'|'transcribe')=>{
    const shouldTranscribe=action!=='save'
    if(locked||(shouldTranscribe&&(!canSend||!allowed||!endpoint)))return
    setBusy(action==='transcribe'?'asr':'import');setError('')
    try{
      if(action!=='transcribe'){
        const result=await go('capture:import',meeting.id)
        if(!result)return
        notify(result==='duplicate'?'本场已有相同录音，已跳过重复导入。':'录音已保存到本机。')
      }
      if(!shouldTranscribe||!target)return
      setBusy('asr')
      const importedOnly=action==='import-transcribe'||imported
      await go('asr:retry',meeting.id,false,true,{...target,importedOnly})
      const updated=await go('meeting:open',meeting.id)
      const old=new Set(detail.segments.map(part=>part.id))
      const relevant=updated.segments.filter(segment=>!importedOnly||segment.source==='import')
      const count=relevant.filter(segment=>!old.has(segment.id)).length
      setAllowed(false)
      if(updated.meeting.status==='failed')throw Error(updated.warning||'转写中断，录音已保留。')
      notify(count?'逐字稿新增 '+count+' 条发言。':relevant.length?'没有新增发言，已有逐字稿已保留。':'未识别到有效发言，请先回听确认录音内容。',!relevant.length)
    }catch(error){
      const message=errorText(error)
      setError(message)
      if(shouldTranscribe)notify(message,true)
    }
    finally{setBusy(undefined)}
  }
  const pick=<div className="inline-actions">
    <button className={'button'+(imported?'':' primary')} disabled={locked||!allowed||!canSend} onClick={()=>void act('import-transcribe')}>选择录音并用{provider}转写</button>
    <button className="button" disabled={locked} onClick={()=>void act('save')}>{busy==='import'?'正在导入…':'仅保存到本机'}</button>
  </div>
  return <Modal title="导入与转写录音" onClose={()=>{if(busy!=='import')onClose()}}>
    <div className="form-body">
      <p>{imported?'已导入到':'录音将保存到'}「{meeting.title}」，转写结果显示在逐字稿中。</p>
      {recording&&<p className="muted">请先结束录音，再导入或转写。</p>}
      {processing&&<div className="import-status" role="status"><strong>{progress||'正在准备转写…'}</strong><small>可以关闭此窗口。请保持应用运行，转写进度也会显示在逐字稿上方。</small></div>}
      {imported&&!processing&&<p className="muted">{wasInterrupted?'上次转写中断。':''}录音已保存在本机，无需再选文件。继续转写会跳过已完成的部分。</p>}
      {previousError&&!processing&&!error&&<p className="form-error">上次豆包拒绝了文件转写请求（403）。可重试标准版，或在设置里测试录音文件密钥。若已配置实时转写，也可手动选「流式补转」。</p>}
      {!!detail.recordings?.length&&<ol className="audio-rows saved-recordings">{detail.recordings.map((row,i)=>
        <li key={i}><button title="从这里回听" onClick={()=>{seek(row.startMs,'import');onClose()}} disabled={locked}>{clock(row.startMs)}</button>
          <strong title={row.name}>{row.name}</strong><small>{clock(row.durationMs)}</small><small>{row.state}</small></li>)}</ol>}
      {!browserEdition&&!processing&&<RecordingQueue meetingId={meeting.id} onPending={setPending} disabled={locked} notify={notify}
        setWorking={v=>setBusy(v?'import':undefined)} onSaved={()=>{setAllowed(false);setError('')}}/>}
      {!processing&&!pending&&selector(()=>{setAllowed(false);setError('')},locked)}
      {!canSend&&<p className="muted">{blocked}</p>}
      {!processing&&!pending&&<label className="check"><input type="checkbox" checked={allowed} disabled={locked||!canSend}
        onChange={e=>setAllowed(e.target.checked)}/><span>允许将待转写的录音和专业热词发送给 {provider}<small className="recipient">{destination?.baseUrl}</small></span></label>}
      {!processing&&!pending&&<div className="import-options">
        {browserEdition&&pick}
        {!!detail.sources.length&&<button className="button primary" disabled={locked||!allowed||!canSend} onClick={()=>void act('transcribe')}>
          {imported?'转写已导入的录音':'转写本场已保存的录音'}</button>}
      </div>}
      {!!detail.segments.length&&<p className="muted">已保存 {detail.segments.length} 条发言</p>}
      {error&&<p className="form-error" role="alert">{error}</p>}
    </div>
    <footer className="modal-actions">
      <button className="button" disabled={busy==='import'} onClick={onClose}>{processing?'在后台继续':'关闭'}</button>
      <button className="button primary" disabled={locked||pending||meeting.privateMode||(!detail.segments.length&&!detail.notes.trim())}
        onClick={onGenerate}>生成纪要</button>
    </footer>
  </Modal>
}

const captureModes=[{id:'mic',title:'仅麦克风',sub:'适合线下面谈',Icon:Mic},{id:'system',title:'仅系统音频',sub:'只录电脑播放的声音',Icon:MonitorSpeaker},{id:'both',title:'双音源',sub:'分轨录制自己和对方',Icon:AudioLines}] as const

export function CaptureForm({meetingId,settings,sensitive,onClose,onStart,preferred}: {preferred?:Mode;meetingId:string;settings:Settings|null;sensitive:boolean;onClose:()=>void;onStart:(mode:Mode,live:boolean,device:string,removeEcho:boolean,agentDestination?:ModelDestination,translationDestination?:ModelDestination)=>Promise<void>}) {
  const [mode,setMode]=useState<Mode>(()=>{
    if(preferred)return preferred
    const previous=localStorage.getItem('last-capture-mode')
    return previous==='mic'||previous==='system'||previous==='both'?previous:(browserEdition?'mic':'both')
  })
  const [live,setLive]=useState(!!settings?.liveTranscribe && !sensitive)
  const [preview,setPreview]=useState<{packs:string[];extra:string[]}>()
  useEffect(()=>{
    let active=true
    setPreview(undefined)
    if(live&&!sensitive&&settings?.contextHotwords!==false){
      go('dictionary:candidates',meetingId).then(value=>{
        if(active&&value.enabled)setPreview(value)
      }).catch(()=>{})
    }
    return ()=>{active=false}
  },[meetingId,live,sensitive,settings?.contextHotwords])
  const [removeEcho,setRemoveEcho]=useState(true)
  const [policy,setPolicy]=useState<AgentPolicy>()
  const [allowAgent,setAllowAgent]=useState(false)
  const [allowTranslation,setAllowTranslation]=useState(false)
  useEffect(()=>{
    if(!browserEdition)void go('agent:settings','meeting',meetingId).then(result=>setPolicy(result.effective)).catch(()=>{})
  },[meetingId])
  const analysis=policy&&policy.cadence!=='manual'&&(policy.summary||policy.questions||policy.metrics||policy.contradictions||policy.topics)
  const destination=(settings?.taskDestinations?.analysis??(settings?{baseUrl:settings.llm.baseUrl,model:settings.chatModel.trim()||settings.llm.model}:undefined))
  const translation=settings?.taskDestinations?.translation??(settings?{baseUrl:settings.llm.baseUrl,model:settings.chatModel.trim()||settings.llm.model}:undefined)
  const [native,setNative]=useState<{id:string;name:string}[]>([])
  const [browser,setBrowser]=useState<{id:string;name:string}[]>([])
  const [device,setDevice]=useState('')
  const [pending,setPending]=useState(false)
  const [error,setError]=useState('')
  useEffect(()=>{
    if(!browserEdition&&!windowsDesktop)void go('capture:devices').then(setNative).catch(()=>{})
    void navigator.mediaDevices?.enumerateDevices().then(items=>setBrowser(items.filter(item=>item.kind==='audioinput'&&item.deviceId&&item.deviceId!=='default').map((item,index)=>({id:item.deviceId,name:item.label||'麦克风 '+(index+1)})))).catch(()=>{})
  },[])
  const canTranscribe=!sensitive&&!settings?.credentialAccess&&(settings?.asr.hasKey||/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])([:/]|$)/.test(settings?.asr.baseUrl??''))
  const unavailable=sensitive?'敏感会议':settings?.credentialAccess==='keychain-unavailable'?'请先在设置中恢复密钥访问':settings?.credentialAccess?'请先在设置中重试读取凭据':'请先在设置中填写实时转写密钥'
  return <Modal title="选择录音来源" onClose={()=>{if(!pending)onClose()}} wide>
    <div className="form-body"><div className="mode-grid">
      {captureModes.map(({id,title,sub,Icon})=><button className={'mode-card '+(mode===id?'selected':'')} aria-pressed={mode===id} key={id}
        disabled={pending} onClick={()=>{setDevice('');setMode(id)}}><Icon size={20}/><strong>{browserEdition&&id==='system'?'共享音频':title}</strong><small>{browserEdition&&id!=='mic'?'从共享选择器选择含声音的来源':sub}</small></button>)}
    </div>
    {mode==='system'&&<p className="muted capture-tip">通常只录到远端声音。也要记录自己的发言时，请选双音源。</p>}
    {mode==='both'&&(browserEdition?<p className="muted capture-tip">建议戴耳机，减少麦克风重复拾取外放声音。</p>:
      <div><label className="check"><input type="checkbox" checked={removeEcho} disabled={pending}
        onChange={e=>setRemoveEcho(e.target.checked)}/>消除外放回声</label>
        <p className="muted capture-tip">外放时减少麦克风重复收录的远端声音，保留你同时说的话。</p></div>)}
    {mode!=='system'&&<label className="field">麦克风设备<select disabled={pending} value={device} onChange={e=>setDevice(e.target.value)}>
      <option value="">系统默认设备</option>{(browserEdition||windowsDesktop||mode==='mic'?browser:native).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
    {windowsDesktop&&mode!=='mic'&&<details className="muted capture-tip">
      <summary>录音时听不到会议声音？</summary>
      <p>请先确认会议软件的扬声器与 Windows 默认输出一致。录音时打开音量混合器，检查会议软件是否静音或音量变小。</p>
      <p>若一开始录音就变小或静音，按 Win + R，输入 mmsys.cpl，在「通信」中选择「不执行任何操作」，应用后再试。</p>
      <button type="button" disabled={pending} className="text-button" onClick={()=>void go('app:privacy','system').catch(()=>setError('请手动打开 Windows 设置 → 系统 → 声音。'))}>打开 Windows 声音设置 ↗</button>
    </details>}
    {preview&&live&&canTranscribe&&!sensitive&&<details className="muted">
      <summary>自动热词 · {preview.packs.join('、')||'暂无明确行业'} · 预计追加 {preview.extra.length} 个</summary>
      <p className="term-preview">{preview.extra.join('　')||'暂无可追加的内置词。'} 转写期间会根据定稿重新匹配。</p>
    </details>}
    <div className="notice"><ShieldCheck size={19}/><span>录音前请征得参会人同意。录音分段保存在本机。{sensitive?'敏感会议已关闭外部转写和 AI。':live&&canTranscribe?<>{settings?.contextHotwords!==false?'本场音频和热词将发送至转写服务。根据主题、已纳入材料和定稿在本机自动选词，仅追加内置术语。':'本场音频和专业热词将发送到以下转写服务。'}<small className="recipient">{settings?.asr.baseUrl}</small></>:'实时转写已关闭，录音不会发送到转写服务。'}</span></div>
    <label className="check"><input type="checkbox" checked={live&&!!canTranscribe} disabled={!canTranscribe||pending} onChange={e=>setLive(e.target.checked)}/>实时转写{!canTranscribe&&('（'+unavailable+'）')}</label>
    {!browserEdition&&live&&canTranscribe&&translation&&<label className="check"><input type="checkbox" checked={allowTranslation} disabled={pending}
      onChange={e=>setAllowTranslation(e.target.checked)}/>实时英译中 · 允许将本场英文逐字稿发送给 {translation.model}（{translation.baseUrl}）</label>}
    {!browserEdition&&analysis&&!sensitive&&destination&&<label className="check"><input type="checkbox" disabled={pending}
      checked={allowAgent} onChange={e=>setAllowAgent(e.target.checked)}/>允许 {destination.model}（{destination.baseUrl}）分析本场逐字稿和会议基本信息</label>}
    {windowsDesktop&&mode!=='mic'&&<p className="muted capture-tip">将录制默认播放设备上的所有声音，包括通知。连接时短暂请求屏幕共享，随即停止视频轨，不保存画面。</p>}
    {browserEdition&&mode!=='mic'&&<p className="muted">建议在 Chrome 或 Edge 选择会议标签页并勾选分享音频。每次共享需要在浏览器确认，页面只使用音频轨。</p>}
    {error&&<div className="form-error" role="alert">{error}{!browserEdition&&<div className="inline-actions"><button className="button" onClick={()=>void go('app:privacy','mic')}>麦克风权限</button><button className="button" onClick={()=>void go('app:privacy','system')}>{windowsDesktop?'声音设置':'屏幕与系统音频权限'}</button></div>}</div>}
    </div>
    <footer className="modal-actions"><button className="button" disabled={pending} onClick={onClose}>取消</button><button className="button primary" disabled={pending} onClick={async()=>{
      setPending(true);setError('')
      try{await onStart(mode,live&&!!canTranscribe,device,removeEcho,allowAgent?destination:undefined,allowTranslation&&live&&canTranscribe?translation:undefined);localStorage.setItem('last-capture-mode',mode)}
      catch(err){setError(errorText(err))}finally{setPending(false)}
    }}><span className="record-dot"/>{pending?'正在连接音频…':'开始录音'}</button></footer>
  </Modal>
}
