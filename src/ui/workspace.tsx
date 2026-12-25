import { minutesView } from '../shared/minutes-view'
import { Hotwords } from './vocabulary'
import { Agenda,chatTarget } from './agenda'
import { useSavedAsr } from './saved-asr'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlignLeft, AudioLines, Bold, Check, ChevronDown, Clock3, Code2, FileText, Highlighter, List, ListChecks, MessageCircle, Quote, Send, Sparkles, Table2, TextCursorInput } from 'lucide-react'
import type { DocMode, GeneratedDocument, InsightRuntime, Material, MeetingDetail, Segment, Settings, Source, Template, TranslationRuntime } from '../shared/types'
import { reviewSections, visibleQuestions } from '../shared/diligence'
import { TranscriptFeed } from './transcript-feed'
import { noteImage, noteSections, transcriptText } from '../shared/transcript'
import { DiligenceQuestions, LiveSummary } from './live-insights'
import { FeishuPublish } from './feishu'
import { MeetingMaterials, PreviewDialog, Screenshots, type Preview } from './materials'
import { browserEdition } from '../web/client'
import { clock, Empty, errorText, go, Markdown, Modal, sourceName, type Notify, type Seek } from './base'

type Activity = Record<string,{message:string;delta:string}>
interface SharedProps { detail:MeetingDetail;seek:Seek;notify:Notify }

function NotePicture({item,meeting,onOpen,onRemove}:{item?:Material;meeting:string;onOpen:(p:Preview)=>void;onRemove?:()=>void}){
  const [picture,setPicture]=useState<Preview>()
  const [failed,setFailed]=useState(false)
  const imageId=item?.id
  useEffect(()=>{
    let active=true
    setPicture(undefined);setFailed(false)
    if(imageId)void go('materials:open',imageId,meeting).then(value=>{
      if(active&&value.material.meetingId===meeting&&value.image)setPicture(value)
      else if(active)setFailed(true)
    }).catch(()=>{if(active)setFailed(true)})
    return()=>{active=false}
  },[meeting,imageId,item?.version])
  return <figure className="note-picture">
    {picture?<button type="button" className="note-zoom" title="点击放大" onClick={()=>onOpen(picture)}>
      <img loading="lazy" src={picture.image} alt={picture.material.name}/>
    </button>:<span className="muted">{failed?'图片无法读取':item?'正在加载图片…':'图片暂不可用'}</span>}
    {onRemove&&<button className="button compact note-remove" title="保留会议材料中的原图" onClick={onRemove}>移出笔记</button>}
  </figure>
}

function Notes({detail,seek,notify,currentTime,onAttachments}:SharedProps & {currentTime:number;onAttachments?:()=>void}) {
  const id=detail.meeting.id
  const storageKey='note-recovery:'+id
  const [text,setText]=useState(()=>localStorage.getItem(storageKey)??detail.notes)
  const [saved,setSaved]=useState(text===detail.notes)
  const [preview,setPreview]=useState(false)
  const [attachments,setAttachments]=useState<Material[]>([])
  const [filePreview,setFilePreview]=useState<Preview>()
  const [importing,setImporting]=useState(false)
  const fileInput=useRef<HTMLInputElement>(null)
  const loadAttachments=useCallback(async()=>setAttachments((await go('materials:list',id)).filter(item=>item.path==='Notes')),[id])
  useEffect(()=>{if(!browserEdition)void loadAttachments().catch(error=>notify(errorText(error),true))},[loadAttachments,notify,detail.materialCount])
  const input=useRef<HTMLTextAreaElement|null>(null)
  const sections=useMemo(()=>noteSections(text),[text])
  const inNote=new Set(sections.map(block=>block.image))
  const position=()=>{
    const area=input.current
    return area?.isConnected?Number(area.dataset.start)+area.selectionStart:latest.current.length
  }
  const focusAt=(offset:number)=>{
    requestAnimationFrame(()=>{
      if(!mounted.current)return
      const area=[...document.querySelectorAll<HTMLTextAreaElement>('.note-body textarea')].reverse().find(node=>Number(node.dataset.start)<=offset)
      if(!area||area.closest('[hidden]'))return
      const cursor=offset-Number(area.dataset.start)
      area.focus();area.setSelectionRange(cursor,cursor)
    })
  }
  const insertImage=(image:string,at:number)=>{
    const mark=noteImage(image)
    change(latest.current.slice(0,at)+mark+latest.current.slice(at))
    focusAt(at+mark.length)
    return at+mark.length
  }
  const addFiles=async(files:File[])=>{
    let at=position()
    const initial=latest.current
    const images:string[]=[]
    setImporting(true)
    try{
      for(const file of files){
        if(file.size>20*1024*1024)throw Error('每个笔记附件不能超过 20 MB。')
        const attachment=await go('materials:import',id,file.name.replace(/^image\./,'粘贴的图片.'),await file.arrayBuffer(),true)
        if(['png','jpg','jpeg'].includes(attachment.type))images.push(attachment.id)
        else if(attachment.error)notify(attachment.name+' 已保存，内容无法解析。'+attachment.error,true)
      }
    }catch(error){notify(errorText(error),true)}
    finally{
      if(mounted.current){
        if(initial!==latest.current)at=position()
        for(const image of images)at=insertImage(image,at)
        setImporting(false)
        await loadAttachments().catch(error=>notify(errorText(error),true))
      }
    }
  }
  const latest=useRef(text)
  const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  const queued=useRef<Promise<unknown>>(Promise.resolve())
  const mounted=useRef(true)
  const flush=useCallback(()=>{
    clearTimeout(timer.current);timer.current=undefined
    const value=localStorage.getItem(storageKey)
    if(value===null)return
    queued.current=queued.current.catch(()=>{}).then(async()=>{
      await go('note:save',id,value)
      if(localStorage.getItem(storageKey)===value)localStorage.removeItem(storageKey)
      if(mounted.current&&latest.current===value)setSaved(true)
    }).catch(error=>notify(errorText(error),true))
  },[id,storageKey,notify])
  useEffect(()=>{
    mounted.current=true
    if(localStorage.getItem(storageKey)!==null)flush()
    window.addEventListener('beforeunload',flush)
    return()=>{mounted.current=false;flush();window.removeEventListener('beforeunload',flush)}
  },[flush,storageKey])
  const change=(value:string)=>{
    latest.current=value
    setText(value);setSaved(false)
    localStorage.setItem(storageKey,value)
    clearTimeout(timer.current)
    timer.current=setTimeout(flush,400)
  }
  const format=(left:string,right='',example='')=>{
    const area=input.current?.isConnected?input.current:document.querySelector<HTMLTextAreaElement>('.note-body textarea')
    if(!area)return
    const start=area.selectionStart,end=area.selectionEnd
    const selection=area.value.slice(start,end)||example
    area.focus()
    if(!document.execCommand('insertText',false,left+selection+right)){
      area.setRangeText(left+selection+right,start,end,'end')
      const block=sections.find(item=>item.start===Number(area.dataset.start))!
      change(text.slice(0,block.start)+area.value+text.slice(block.start+block.text.length))
    }
  }
  const tools=[
    {label:'标题',Icon:TextCursorInput,run:()=>format('## ','','标题')},
    {label:'加粗',Icon:Bold,run:()=>format('**','**','文字')},
    {label:'高亮',Icon:Highlighter,run:()=>format('==','==','重点')},
    {label:'列表',Icon:List,run:()=>format('- ','','条目')},
    {label:'待办',Icon:ListChecks,run:()=>format('- [ ] ','','事项')},
    {label:'引用',Icon:Quote,run:()=>format('> ','','引文')},
    {label:'代码',Icon:Code2,run:()=>format('`','`','代码')},
    {label:'表格',Icon:Table2,run:()=>format('\n| 字段 | 内容 |\n| --- | --- |\n|  |  |\n')},
    {label:'插入时间标记',Icon:Clock3,run:()=>format('['+clock(currentTime)+'] ')},
  ]
  return <div className="notes">
    <div className="work-title"><div><h2>我的笔记</h2><span><Check size={13}/>{saved?'已保存到本机':'正在保存…'}</span></div>
      <div className="switch"><button className={!preview?'on':''} onClick={()=>setPreview(false)}>编辑</button><button className={preview?'on':''} onClick={()=>{flush();setPreview(true)}}>预览</button></div></div>
    <div className="notepad" onDragOver={e=>{if(!browserEdition&&e.dataTransfer.types.includes('Files'))e.preventDefault()}}
      onDrop={e=>{if(browserEdition||!e.dataTransfer.files.length)return;e.preventDefault();if(!importing)void addFiles([...e.dataTransfer.files])}}>
      <div className="format-bar">{tools.map(({label,Icon,run})=><button key={label} className="icon" aria-label={label} title={label} disabled={preview}
        onMouseDown={e=>e.preventDefault()} onClick={run}><Icon size={16}/></button>)}
        <span>Markdown</span></div>
      {!browserEdition&&<div className="notes-attachments">
        <button className="button compact" onClick={()=>fileInput.current?.click()} disabled={importing}>{importing?'正在解析…':'添加幻灯片、PDF 或图片'}</button>
        <input ref={fileInput} hidden type="file" multiple accept=".pptx,.png,.jpg,.jpeg,.pdf" disabled={importing}
          onChange={e=>{const files=[...e.currentTarget.files??[]];e.currentTarget.value='';if(files.length)void addFiles(files)}}/>
        {onAttachments&&<button className="button compact" onClick={onAttachments}>截图记录</button>}
        {attachments.filter(item=>!inNote.has(item.id)).map(item=>['png','jpg','jpeg'].includes(item.type)
          ?<button className="button compact" key={item.id} onClick={()=>insertImage(item.id,position())}>插入图片 · {item.name}</button>
          :<button className="button compact" key={item.id} onClick={()=>void go('materials:open',item.id,id).then(setFilePreview).catch(error=>notify(errorText(error),true))}>
          {item.name}{item.error?' · 解析失败':''}</button>)}
        {!!attachments.length&&!detail.meeting.privateMode&&<small className="notes-sharing muted">在「核心摘要」授权后可使用附件内容。</small>}
      </div>}
      <div className={'note-body'+(preview?' note-preview':'')}>
      {preview&&!text&&<Empty icon={<AlignLeft/>} title="还没有笔记"/>}
      {sections.map((block,index)=>{
        const end=block.start+block.text.length
        const image=block.image
        return <div className="note-block" key={index}>
        {preview?(block.text&&<Markdown content={block.text} seek={seek}/>)
        :<textarea data-start={block.start} rows={1} aria-label={index?'图片后的笔记 '+index:'我的笔记 Markdown'} value={block.text}
          spellCheck={false} onFocus={e=>{input.current=e.currentTarget}}
          onChange={e=>change(text.slice(0,block.start)+e.target.value+text.slice(end))} onBlur={flush}
        onPaste={e=>{
          if(browserEdition)return
          input.current=e.currentTarget
          const files=[...e.clipboardData.files]
          if(!files.length&&/PowerPoint|mso-presentation|schemas-microsoft-com:office:powerpoint/i.test(e.clipboardData.getData('text/html'))){
            const slide=e.clipboardData.getData('text/plain').trim()
            if(slide)files.push(new File([slide],'粘贴的幻灯片文字.txt'))
          }
          if(files.length){e.preventDefault();if(!importing)void addFiles(files)}
        }}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return
          if((e.metaKey||e.ctrlKey)&&e.key==='b'){e.preventDefault();format('**','**','文字');return}
          const area=e.currentTarget
          if(e.shiftKey||area.selectionStart!==area.selectionEnd)return
          if(e.key==='ArrowLeft'&&index&&area.selectionStart===0){
            e.preventDefault()
            const before=sections[index-1]
            focusAt(before.start+before.text.length)
          }
          if(e.key==='ArrowRight'&&image&&area.selectionStart===block.text.length){
            e.preventDefault();focusAt(sections[index+1].start)
          }
        }}
        placeholder={index||text?'':browserEdition?'记录会议中的关键数据、判断和待追问的问题。':'记录要点、粘贴图片，或把文件拖到这里。'}/>}
        {image&&<NotePicture key={image} item={attachments.find(item=>item.id===image)} meeting={id} onOpen={setFilePreview}
          onRemove={preview?undefined:()=>{change(text.slice(0,end)+text.slice(end+noteImage(image).length));focusAt(end)}}/>}
      </div>})}
      </div>
      <footer><span><span className="local-dot"/>本地自动保存</span><span>{sections.reduce((sum,part)=>sum+[...part.text].length,0).toLocaleString()} 字符</span></footer>
    </div>
    {filePreview&&<PreviewDialog preview={filePreview} onClose={()=>setFilePreview(undefined)}/>}
  </div>
}

const modeOptions: {id:DocMode;name:string}[]=[
  {id:'detailed',name:'详细纪要'},{id:'summary',name:'核心观点摘要'},{id:'qa',name:'问答整理'},{id:'topics',name:'按议题组织'},{id:'custom',name:'自定义生成'},
]
export function GenerateForm({detail,templates,initialMode,onClose,onRun}: {detail:MeetingDetail;templates:Template[];initialMode:DocMode;onClose:()=>void;onRun:(id:string,mode:DocMode,custom:string,word:boolean)=>void}) {
  const [template,setTemplate]=useState(templates.some(t=>t.id===detail.meeting.templateId)?detail.meeting.templateId:templates[0]?.id??'')
  const [mode,setMode]=useState(initialMode)
  const [custom,setCustom]=useState('')
  const [allowed,setAllowed]=useState(false)
  const [word,setWord]=useState(false)
  const [fileBusy,setFileBusy]=useState(false)
  const [fileError,setFileError]=useState('')
  const layout=templates.find(item=>item.id===template)?.wordLayout
  return <Modal title="生成会议纪要" onClose={onClose}>
    <form onSubmit={e=>{e.preventDefault();onRun(template,mode,custom,word)}}>
      <div className="form-body"><label className="field">纪要模板<select value={template} onChange={e=>setTemplate(e.target.value)}>{templates.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      <label className="field">生成模式<select value={mode} onChange={e=>setMode(e.target.value as DocMode)}>{modeOptions.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      {layout&&<p className="muted">Word 版式 · {layout.name}</p>}
      <label className="field">补充要求（可选）<textarea rows={5} maxLength={72000} value={custom} onChange={e=>setCustom(e.target.value)} placeholder="例如：展开描述销售周期和客户集中度。"/></label>
      {!browserEdition&&<><button className="button compact" type="button" disabled={fileBusy} onClick={async()=>{
        setFileBusy(true);setFileError('')
        try{const text=await go('template:pick-instructions');if(text)setCustom(text)}
        catch(error){setFileError(errorText(error))}finally{setFileBusy(false)}
      }}>从文件导入要求</button>
      {fileError&&<p role="alert" className="form-error">{fileError}</p>}
      <label className="check"><input type="checkbox" checked={word} onChange={e=>setWord(e.target.checked)}/>生成后保存为 Word</label></>}
      <label className="check"><input type="checkbox" checked={allowed} disabled={detail.meeting.privateMode} onChange={e=>setAllowed(e.target.checked)}/>允许将逐字稿、笔记、会议背景和生成要求发送给纪要模型</label>
      {detail.meeting.privateMode&&<p className="muted">此会议处于敏感模式。</p>}</div>
      <footer className="modal-actions"><button className="button" type="button" onClick={onClose}>取消</button><button className="button primary" disabled={!allowed||!template||fileBusy}><Sparkles size={15}/>生成纪要</button></footer>
    </form>
  </Modal>
}

function Documents({detail,seek,notify,summary,generate,activity,version,onVersion,onImport}:SharedProps&{
  summary:boolean;generate:()=>void;activity?:Activity[string];version:string;onVersion:(id:string)=>void;onImport?:()=>void
}) {
  const documents=detail.documents.filter(item=>summary?item.mode==='summary':item.mode!=='summary')
  const [editing,setEditing]=useState<GeneratedDocument|null>(null)
  const [value,setValue]=useState('')
  const [busy,setBusy]=useState(false)
  const doc=documents.find(item=>item.id===version)??documents[0]
  return <div className="document-pane">
    <div className="work-title"><div><h2>{summary?'核心摘要':'会议纪要'}</h2>{doc&&<span>版本 {doc.version} · {doc.model}</span>}</div>
      {doc&&<div className="inline-actions"><select className="small-select" aria-label="版本" value={doc.id} onChange={e=>onVersion(e.target.value)}>{documents.map(item=><option key={item.id} value={item.id}>版本 {item.version}</option>)}</select>
      {!browserEdition&&<button className="button compact" onClick={()=>void go('document:word',detail.meeting.id,doc.id).then(saved=>{if(saved)notify('Word 纪要已保存。')}).catch(error=>notify(errorText(error),true))}>导出纪要 Word</button>}
      <button className="button compact" onClick={()=>{setEditing(doc);setValue(doc.content)}}>编辑</button>{!browserEdition&&!summary&&<FeishuPublish key={doc.id} meeting={detail.meeting} doc={doc} notify={notify}/>}</div>}</div>
    {activity&&<div className="activity"><Sparkles size={15}/>{activity.message||'正在生成纪要…'}</div>}
    {activity?.delta&&<div className="document-sheet draft"><Markdown content={minutesView(activity.delta)} seek={seek}/></div>}
    {doc?<div className="document-sheet"><Markdown content={minutesView(doc.content,doc.evidence)} evidence={doc.evidence} seek={seek}/></div>
      :!activity&&<Empty icon={<FileText size={23}/>} title={summary?'还没有核心摘要':'还没有会议纪要'} action={<div className="inline-actions">
        {!summary&&onImport&&<button className="button" onClick={onImport}>导入录音整理纪要</button>}
        <button className="button" onClick={generate} disabled={detail.meeting.privateMode}><Sparkles size={15}/>{summary?'生成摘要':'生成纪要'}</button>
      </div>}>根据逐字稿、笔记和会议背景生成纪要。</Empty>}
    {editing&&<Modal wide title={`编辑版本 ${editing.version}`} onClose={()=>{if(!busy)setEditing(null)}}>
      <div className="form-body"><label className="field">纪要 Markdown<textarea rows={14} value={value} onChange={e=>setValue(e.target.value)}/></label></div>
      <footer className="modal-actions"><button className="button" disabled={busy} onClick={()=>setEditing(null)}>取消</button><button className="button primary" disabled={busy} onClick={async()=>{
        setBusy(true)
        try{await go('document:save',detail.meeting.id,editing.id,value);onVersion('');setEditing(null);notify('已保存为新版本。')}
        catch(err){notify(errorText(err),true)}finally{setBusy(false)}
      }}>保存新版本</button></footer>
    </Modal>}
  </div>
}

export function Workspace({settings,detail,seek,notify,tab,onTab,generate,currentTime,activity,version,onVersion,insightRuntime,onEnable,onDisable,onRetry,onQuestions,onImport}:SharedProps&{
  settings:Settings|null;tab:string;onTab:(tab:string)=>void;generate:(mode:DocMode)=>void;currentTime:number;activity:Activity;version:string;onVersion:(id:string)=>void
  insightRuntime:InsightRuntime;onEnable:(token?:string)=>Promise<void>;onDisable:()=>Promise<void>;onRetry:()=>Promise<void>;onQuestions:()=>void
  onImport?:()=>void
}) {
  const tabItems=[['notes','会议笔记'],['summary','核心摘要'],['doc','完整纪要'],['checks','待核实事项'],
    ...browserEdition?[]:[['data','结构化数据'],['materials','会议材料']]]
  const latest=detail.documents.find(item=>item.mode!=='summary')??detail.documents[0]
  const checks=latest?reviewSections(latest.content).join('\n'):''
  const findings=(insightRuntime.preview??detail.insights).findings??[]
  const labels={metric:'关键数据',gap:'信息缺口',contradiction:'说法不一致',topic:'议题'}
  const items=tab==='data'?findings.filter(item=>item.kind==='metric'||item.kind==='topic'):findings.filter(item=>item.kind==='contradiction'||item.kind==='gap')
  const summary=<>
        <LiveSummary embedded={false} detail={detail} runtime={insightRuntime} seek={seek} destination={(settings?.taskDestinations?.analysis??(settings?{baseUrl:settings.llm.baseUrl,model:settings.chatModel.trim()||settings.llm.model}:undefined))}
          onEnable={onEnable} onDisable={onDisable} onRetry={onRetry} onQuestions={onQuestions}/>
        {(detail.documents.some(doc=>doc.mode==='summary')||activity.generate)&&<details className="saved-summaries" open={activity.generate?true:undefined}>
          <summary>已保存的摘要</summary>
          <Documents detail={detail} seek={seek} notify={notify} summary version={version} onVersion={onVersion} activity={activity.generate} generate={()=>generate('summary')}/>
        </details>}
      </>
  const analysis=<div className="document-pane"><div className="work-title"><div><h2>{tab==='data'?'结构化数据':'待核实事项'}</h2></div></div>
        {items.map(item=><article className="brief-item" key={item.id}><strong>{labels[item.kind]}</strong><p>{item.text}</p>
          {item.evidence.map(ref=><button className="timestamp" key={ref.segmentId} onClick={()=>seek(ref.startMs,ref.source)}>{clock(ref.startMs)} · 会议原话</button>)}
          {item.materials.map(ref=><details key={ref.id}><summary>{ref.name} · {ref.location} · 版本 {ref.version}</summary><p>{ref.text}</p></details>)}
        </article>)}
        {tab==='checks'&&checks&&<div className="document-sheet"><Markdown content={checks} evidence={latest?.evidence} seek={seek}/></div>}
        {!items.length&&(tab==='data'||!checks)&&<Empty icon={<ListChecks size={25}/>} title="暂无分析结果">在「核心摘要」开启实时分析后，可在这里查看结果和对应的原话。</Empty>}
      </div>
  return <section className="work-area" aria-label="会议工作台">
    <div className="tabs" role="tablist">{tabItems.map(([id,label])=><button role="tab" aria-selected={tab===id||id==='notes'&&tab==='screenshots'} key={id} onClick={()=>onTab(id)}>{label}</button>)}</div>
    <div className="workspace-scroll" role="tabpanel">
      <div className="note-only" hidden={tab!=='notes'}>
        <Notes key={detail.meeting.id} detail={detail} seek={seek} notify={notify} currentTime={currentTime} onAttachments={()=>onTab('screenshots')}/>
      </div>
      {tab==='screenshots'&&!browserEdition&&<><button className="button compact notes-return" onClick={()=>onTab('notes')}>返回笔记</button>
        <Screenshots meeting={detail.meeting} settings={settings} notify={notify}/></>}
      {tab==='summary'&&summary}
      {(tab==='data'||tab==='checks')&&analysis}
      {tab==='materials'&&!browserEdition&&<MeetingMaterials key={detail.meeting.id} meeting={detail.meeting} settings={settings} notify={notify}/>}
      {tab==='doc'&&<Documents detail={detail} seek={seek} notify={notify} summary={false} version={version} onVersion={onVersion}
        activity={activity.generate} generate={()=>generate('detailed')} onImport={onImport}/>}
    </div>
  </section>
}

export function RightPanel({settings,detail,seek,notify,activity,run,tab,onTab,onClose,insightRuntime,translation,onSummary}:SharedProps&{
  settings:Settings|null;activity:Activity;run:(action:()=>Promise<unknown>)=>Promise<void>;tab:string;onTab:(tab:string)=>void;onClose:()=>void;insightRuntime:InsightRuntime;translation:TranslationRuntime;onSummary:()=>void
}) {
  const [source,setSource]=useState<Source|'all'>('all')
  const [drafts,setDrafts]=useState({general:'',meeting:''})
  const [pendingQuestion,setPendingQuestion]=useState('')
  const [general,setGeneral]=useState(false)
  const draftKey=general?'general':'meeting'
  const question=drafts[draftKey]
  const setQuestion=(text:string)=>setDrafts(current=>({...current,[draftKey]:text}))
  const history=detail.chats.filter(item=>!!item.general===general)
  const targetModel=chatTarget(settings)
  const response=general?activity.general:activity.chat
  const chatBox=useRef<HTMLDivElement>(null)
  useEffect(()=>{if(chatBox.current)chatBox.current.scrollTop=chatBox.current.scrollHeight},[general,tab,history.length,response?.delta,pendingQuestion])
  const [editing,setEditing]=useState<Segment|null>(null)
  const [corrected,setCorrected]=useState('')
  const [speakerName,setSpeakerName]=useState('')
  const [saveBusy,setSaveBusy]=useState(false)
  const [matching,setMatching]=useState(false)
  const [retry,setRetry]=useState(false)
  const [full,setFull]=useState(false)
  const [authorized,setAuthorized]=useState(false)
  const canAsk=!!question.trim()&&authorized&&!pendingQuestion&&!detail.meeting.privateMode
  const [chatTranscript,setChatTranscript]=useState(false)
  const {target,selector}=useSavedAsr(settings)
  const [retryAllowed,setRetryAllowed]=useState(false)
  const [allowTranslation,setAllowTranslation]=useState(false)
  const [translationBusy,setTranslationBusy]=useState(false)
  const editSegment=useCallback((segment:Segment)=>{
    setEditing(segment)
    setCorrected(segment.corrected??segment.raw)
    setSpeakerName(segment.speakerName??'')
  },[])
  const starSegment=useCallback((segment:Segment)=>{
    void run(()=>go('segment:edit',detail.meeting.id,segment.id,segment.corrected,!segment.starred))
  },[run,detail.meeting.id])
  const disabled=detail.meeting.privateMode||['recording','paused','processing'].includes(detail.meeting.status)
  const changeCorrected=async(v:string|null)=>{
    if(!editing)return
    setSaveBusy(true)
    try{await go('segment:edit',detail.meeting.id,editing.id,v,editing.starred,speakerName);setEditing(null)}
    catch(err){notify(errorText(err),true)}finally{setSaveBusy(false)}
  }
  const checks=useMemo(()=>reviewSections(detail.documents.find(item=>item.mode!=='summary')?.content??''),[detail.documents])
  const openQuestions=visibleQuestions(insightRuntime.preview??detail.insights,checks,detail.meeting.agenda).filter(item=>item.status==='open').length+(detail.meeting.agenda?.filter(q=>!q.done).length??0)
  return <aside className="right-panel" aria-label="会议助手">
    <div className="right-title"><strong><AudioLines size={18}/> 会议助手</strong><button className="icon" title="折叠会议助手" aria-label="折叠会议助手" onClick={onClose}><ChevronDown size={16}/></button></div>
    <div className="tabs" role="tablist">{[['transcript','实时逐字稿'],['questions','尽调问题'],['chat','会议问答']].map(([id,label])=><button key={id} role="tab" aria-label={id==='questions'&&openQuestions?label+'，'+openQuestions+' 条待追问':label} aria-selected={tab===id} onClick={()=>onTab(id)}>{label}{id==='questions'&&openQuestions>0&&<span className="question-count">{openQuestions}</span>}</button>)}</div>
    {tab==='transcript'&&<><div className="panel-filter"><label><select aria-label="按音源筛选" value={source} onChange={e=>setSource(e.target.value as Source|'all')}>
      <option value="all">全部音源</option>{Object.entries(sourceName).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
      <button className="text-button" disabled={detail.meeting.privateMode||translationBusy} aria-pressed={translation.enabled}
        onClick={()=>translation.enabled?void run(()=>go('translation:disable',detail.meeting.id)):setAllowTranslation(true)}>
        {translation.enabled?'停止翻译':'实时翻译'}</button>
      <Hotwords meeting={detail.meeting} notify={notify}/>
      <button className="text-button" disabled={disabled||!detail.sources.length} onClick={()=>{setRetryAllowed(false);setRetry(true)}}>重新转写</button></div>
      {!browserEdition&&!['recording','paused','processing'].includes(detail.meeting.status)&&detail.sources.length>0&&detail.segments.length>0&&<div className="panel-filter">
        <button className="text-button" disabled={saveBusy||matching} title="只在本机分析录音，保留手动姓名和文字修改" onClick={async()=>{
          setMatching(true)
          try{
            const count=await go('speakers:rebuild',detail.meeting.id)
            const remaining=detail.segments.length-count
            notify('按音色识别了 '+count+' 条发言'+(remaining>0?'，另有 '+remaining+' 条音色待确认。':'。'))
          }catch(error){notify(errorText(error),true)}finally{setMatching(false)}
        }}>{matching?'正在本机区分发言人…':'按音色重新区分发言人'}</button></div>}
      {translation.enabled&&<div className="translation-status" role="status">
        <span>{translation.phase==='error'?translation.message:translation.phase==='streaming'?'正在翻译为中文…':'中文翻译已开启'}</span>
        {translation.phase==='error'&&<button className="text-button" onClick={()=>void run(()=>go('translation:retry',detail.meeting.id))}>重试</button>}
      </div>}
      <TranscriptFeed key={source} segments={detail.segments} source={source} activity={activity}
        privateMode={detail.meeting.privateMode} hasAudio={!!detail.sources.length} seek={seek} onEdit={editSegment} onStar={starSegment}/></>}
    {tab==='questions'&&<div className="panel-scroll"><Agenda meeting={detail.meeting} settings={settings} notify={notify}/><DiligenceQuestions detail={detail} runtime={insightRuntime} seek={seek} onSummary={onSummary}
      onFeedback={browserEdition?undefined:(id,status)=>void run(()=>go('agent:feedback',detail.meeting.id,id,status))}/></div>}
    {tab==='chat'&&<><div className="panel-filter">
        {[false,true].map(flag=><button key={String(flag)} className="text-button" aria-pressed={flag===general} disabled={!!pendingQuestion}
          onClick={()=>{if(flag!==general){setGeneral(flag);setAuthorized(false);setChatTranscript(false)}}}>{flag?'通用知识':'本场会议'}</button>)}
        {!general&&<button className="text-button" aria-pressed={chatTranscript} onClick={()=>setChatTranscript(value=>!value)}>{chatTranscript?'隐藏最近发言':'显示最近发言'}</button>}</div>
      {chatTranscript&&<div className="chat-transcript" aria-label="最近逐字稿">{detail.segments.slice(-5).map(part=><article key={part.id}>
        <button className="timestamp" onClick={()=>seek(part.startMs,part.source)}>{clock(part.startMs)}</button> {transcriptText(part)}
      </article>)}</div>}
      <div className="panel-scroll chat-scroll" ref={chatBox}>
      {general&&!history.length&&!pendingQuestion&&<Empty icon={<MessageCircle size={22}/>} title="随时问个术语">只发送这次输入，不带会议或历史对话。回答来自模型知识，不联网查证。</Empty>}
      {!general&&history.length===0&&!pendingQuestion&&<Empty icon={<MessageCircle size={22}/>} title="关于这场会议提问">根据本场逐字稿和笔记回答，点击引用可回听原话。</Empty>}
      {history.map(item=><article key={item.id} className={'chat-message '+item.role}>
        <small>{item.role==='user'?'我':general?'通用知识 · 未联网':'Copilot'}</small><Markdown content={item.content} evidence={item.evidence} seek={seek} plainLinks={general}/></article>)}
      {pendingQuestion&&<article className="chat-message user"><small>我</small><p>{pendingQuestion}</p></article>}
      {response&&<article className="chat-message assistant"><small>Copilot · {response.message||'正在回答'}</small>
        {response.delta&&<Markdown content={response.delta} seek={seek} plainLinks={general}/>}</article>}
    </div>
      <form className="chat-form" onSubmit={async e=>{
        e.preventDefault();if(!canAsk)return
        setPendingQuestion(question.trim())
        try{
          if(general){
            if(!targetModel)throw Error('请先配置问答模型。')
            await go('ai:general',detail.meeting.id,question,true,targetModel)
          }else await go('ai:ask',detail.meeting.id,question,true)
          setQuestion('')
        }
        catch(err){notify(errorText(err),true)}finally{setPendingQuestion('')}
      }}>
        <label className="check"><input type="checkbox" checked={authorized&&!detail.meeting.privateMode} disabled={detail.meeting.privateMode} onChange={e=>setAuthorized(e.target.checked)}/>{general?'仅发送本次问题给 '+(targetModel?.model??'问答模型'):'允许将问题和本场会议内容发送给问答模型'}</label>
        <div className="question-box"><textarea rows={2} value={question} onChange={e=>setQuestion(e.target.value)} aria-label="会议问题" aria-describedby="chat-keys"
          onKeyDown={e=>{
            if(e.key!=='Enter'||e.shiftKey||e.ctrlKey||e.metaKey||e.altKey||e.nativeEvent.isComposing||e.nativeEvent.keyCode===229)return
            e.preventDefault()
            if(e.repeat)return
            if(canAsk)e.currentTarget.form?.requestSubmit()
            else if(question.trim()&&!authorized&&!detail.meeting.privateMode)notify('请先勾选上方的发送授权。')
          }}
          disabled={detail.meeting.privateMode||!!pendingQuestion} placeholder={detail.meeting.privateMode?'敏感会议已禁用 AI':general?'例如，什么是先进封装？':'例如，哪些收入数据还需要核实？'}/>
          <button className="icon" aria-label="发送问题" title="发送问题 (Enter)" disabled={!canAsk}><Send size={16}/></button></div>
        <small id="chat-keys">Enter 发送 · Shift + Enter 换行</small>
      </form></>}
    {editing&&<Modal title={'校正逐字稿 · '+clock(editing.startMs)} onClose={()=>{if(!saveBusy)setEditing(null)}}>
      <div className="form-body"><label className="field">转写原文<div className="original-text">{editing.raw}</div></label>
      <label className="field">发言人<input value={speakerName} maxLength={80} placeholder="留空时使用自动标签" onChange={e=>setSpeakerName(e.target.value)}/></label>
      <label className="field">校正内容<textarea rows={5} autoFocus value={corrected} onChange={e=>setCorrected(e.target.value)}/></label></div>
      <footer className="modal-actions"><button className="button" disabled={saveBusy} onClick={()=>void changeCorrected(null)}>恢复原稿</button><button className="button primary" disabled={saveBusy} onClick={()=>void changeCorrected(corrected)}>保存校正</button></footer>
    </Modal>}
    {retry&&<Modal title="重新转写本场录音" onClose={()=>setRetry(false)}>
      <div className="form-body"><p className="muted">默认只补转未完成的片段。已校正、已标星或已注明发言人的内容会保留。</p>
      {selector(()=>setRetryAllowed(false))}
      <label className="check"><input type="checkbox" checked={full} onChange={e=>setFull(e.target.checked)}/>同时重新识别已完成的片段</label>
      <label className="check"><input type="checkbox" checked={retryAllowed} onChange={e=>setRetryAllowed(e.target.checked)}/><span>允许将本场各音轨和专业热词发送至转写服务<small className="recipient">{target?.destination.baseUrl}</small></span></label></div>
      <footer className="modal-actions"><button className="button" onClick={()=>setRetry(false)}>取消</button><button className="button primary" disabled={!retryAllowed||!target}
      onClick={()=>{setRetry(false);setRetryAllowed(false);void run(()=>go('asr:retry',detail.meeting.id,full,true,target))}}>开始转写</button></footer>
    </Modal>}
    {allowTranslation&&<Modal title="启用实时中文翻译" onClose={()=>{if(!translationBusy)setAllowTranslation(false)}}>
      <div className="form-body"><p className="muted">允许将本场已定稿的英文片段发送给设置中的问答模型。中文译文会显示在原文下方，并保存在本机。</p></div>
      <footer className="modal-actions"><button className="button" disabled={translationBusy} onClick={()=>setAllowTranslation(false)}>取消</button>
        <button className="button primary" disabled={translationBusy||detail.meeting.privateMode} onClick={async()=>{
          setTranslationBusy(true)
          try{await go('translation:enable',detail.meeting.id,true);setAllowTranslation(false)}
          catch(error){notify(errorText(error),true)}finally{setTranslationBusy(false)}
        }}>{translationBusy?'正在启用…':'允许并翻译'}</button></footer>
    </Modal>}
  </aside>
}
