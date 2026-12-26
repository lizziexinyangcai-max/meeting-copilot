import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Archive, ArrowDownToLine, AudioLines, BookOpen, Check, ChevronLeft, FileText, FolderClosed,
  Inbox, MoreHorizontal, PanelLeftClose, PanelLeftOpen, PanelRightOpen, Plus, Search, Settings as Gear, Shield,
  Sparkles, Star, TriangleAlert, Upload, X,
} from 'lucide-react'
import type { AppEvent, DocMode, InsightRuntime, Meeting, MeetingDetail, Mode, ModelDestination, SearchResult, Settings, Source, Template, TranslationRuntime } from '../shared/types'
import { api, emptyMeeting, Empty, errorText, go, localDate, Modal, ResizeHandle, statusName, type Notify, type Seek } from './base'
import { AudioImportForm, CaptureForm, MeetingForm } from './meeting-forms'
import type { Scenario } from '../shared/readiness'
import { Setup } from './setup'
import { Library, Resources, SettingsPage, type LibraryPage } from './library'
import { MeetingSettingsDialog } from './agent-settings'
import { LocalLibrary } from './materials'
import { GenerateForm, RightPanel, Workspace } from './workspace'
import { Playback, RecorderBar, type CaptureUI, type PlaybackRequest } from './player'
import { captureInput, MicCapture, type CaptureInput } from './capture'
import { browserEdition, windowsDesktop, webCaptureAlive } from '../web/client'
import { stoppedInsights } from './live-insights'
import './style.css'

const nav = [
  {id:'all',label:'全部会议',Icon:Inbox},{id:'projects',label:'项目知识库',Icon:FolderClosed},
  {id:'knowledge',label:'本地资料库',Icon:BookOpen},
  {id:'starred',label:'星标会议',Icon:Star},{id:'archive',label:'已归档',Icon:Archive},
  {id:'dictionary',label:'专业词库',Icon:BookOpen},{id:'templates',label:'纪要模板',Icon:FileText},
] as const
const availableNav=nav.filter(item=>!browserEdition||item.id!=='knowledge')
type Activity = Record<string,{message:string;delta:string}>
type DialogName = 'guided-create'|'create'|'edit'|'capture'|'generate'|'delete'|'agent-settings'|'audio-import'|null

function App(){
  const [meetings,setMeetings]=useState<Meeting[]>([])
  const [templates,setTemplates]=useState<Template[]>([])
  const [settings,setSettings]=useState<Settings|null>(null)
  const [page,setPage]=useState<LibraryPage>('all')
  const [detail,setDetail]=useState<MeetingDetail|null>(null)
  const selected=useRef<string|null>(null)
  const [query,setQuery]=useState('')
  const [search,setSearch]=useState<SearchResult[]>([])
  const [loaded,setLoaded]=useState(false)
  const [bootError,setBootError]=useState('')
  const [message,setMessage]=useState<{text:string;error:boolean}|null>(null)
  const [dialog,setDialog]=useState<DialogName>(null)
  const [guide,setGuide]=useState<{scenario:Scenario;privateMode:boolean;initial?:string}>()
  const [preferred,setPreferred]=useState<Mode>()
  const [busy,setBusy]=useState(false)
  const [mode,setMode]=useState<DocMode>('detailed')
  const [workspaceTab,setWorkspaceTab]=useState('notes')
  const [rightTab,setRightTab]=useState('transcript')
  const [version,setVersion]=useState('')
  const [sideVisible,setSideVisible]=useState(()=>localStorage.getItem('sidebar-collapsed')!=='1')
  const [rightVisible,setRightVisible]=useState(true)
  const [sideWidth,setSideWidth]=useState(232)
  const [rightWidth,setRightWidth]=useState(()=>Math.min(650,Math.max(230,Number(localStorage.getItem('assistant-width'))||350)))
  const [request,setRequest]=useState<PlaybackRequest|null>(null)
  const [position,setPosition]=useState(0)
  const [activities,setActivities]=useState<Record<string,Activity>>({})
  const [liveInsights,setLiveInsights]=useState<Record<string,InsightRuntime>>({})
  const [translations,setTranslations]=useState<Record<string,TranslationRuntime>>({})
  const [capture,setCapture]=useState<CaptureUI|null>(null)
  const captureRef=useRef<CaptureUI|null>(null)
  const mic=useRef<MicCapture|null>(null)
  const messageTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  const listRefresh=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  const sequence=useRef(0)

  const notify:Notify=useCallback((text,failure=false)=>{
    setMessage({text,error:failure})
    clearTimeout(messageTimer.current)
    messageTimer.current=setTimeout(()=>setMessage(null),failure?9500:3800)
  },[])
  const run=useCallback(async(operation:()=>Promise<unknown>)=>{
    try{await operation()}catch(error){notify(errorText(error),true)}
  },[notify])
  const seek:Seek=useCallback((ms,source)=>{
    if(!Number.isFinite(ms))return
    setRequest({ms,source,index:Date.now()+Math.random()})
    setPosition(ms)
  },[])
  const updateCapture=useCallback((next:CaptureUI|null)=>{
    captureRef.current=next
    setCapture(next)
  },[])
  const loadMeetings=useCallback(()=>void go('meeting:list').then(setMeetings).catch(error=>notify(errorText(error),true)),[notify])
  const loadTemplates=useCallback(()=>void go('template:list').then(setTemplates).catch(error=>notify(errorText(error),true)),[notify])
  const refresh=useCallback((id:string)=>{
    const index=++sequence.current
    void go('meeting:open',id).then(result=>{if(selected.current===id&&index===sequence.current)setDetail(result)}).catch(error=>{
      if(selected.current===id&&index===sequence.current)notify(errorText(error),true)
    })
  },[notify])
  const openMeeting=useCallback((id:string,time?:number,source?:Source)=>{
    if(selected.current!==id){
      selected.current=id
      setDetail(null);setWorkspaceTab('notes');setRightTab('transcript');setPosition(0);setRequest(null);setVersion('')
      void go('insights:status',id).then(runtime=>setLiveInsights(all=>({...all,[id]:all[id]??runtime}))).catch(()=>{})
      void go('translation:status',id).then(runtime=>setTranslations(all=>({...all,[id]:all[id]??runtime}))).catch(()=>{})
    }
    if(time!==undefined){seek(time,source);setRightTab('transcript')}
    refresh(id)
  },[refresh,seek])
  const navigate=useCallback((target:LibraryPage)=>{
    if(target!=='settings'&&target!=='setup')setGuide(undefined)
    selected.current=null;++sequence.current
    setDetail(null);setPage(target);setQuery('');setPosition(0);setRequest(null)
  },[])
  useEffect(()=>{
    if(!api){setBootError('请通过 Meeting Copilot.app 启动。');return}
    void Promise.all([go('meeting:list'),go('template:list')]).then(([list,templates])=>{
      setMeetings(list);setTemplates(templates);setLoaded(true)
    }).catch(err=>setBootError(errorText(err)))
    void go('settings:get').then(setSettings).catch(err=>notify(errorText(err),true))
    return api.subscribe((event:AppEvent)=>{
      const id=event.meetingId
      if(event.kind==='changed'){
        const visible=selected.current
        if(visible&&(!id||id===visible))refresh(visible)
        clearTimeout(listRefresh.current);listRefresh.current=setTimeout(loadMeetings,160)
      }
      if(event.kind==='capture'){
        const current=captureRef.current
        if(!current||current.id!==id)return
        if(event.stopped){
          mic.current?.close();mic.current=null;updateCapture(null)
          if(event.message)notify(event.message,true)
        }else if(event.frames!==undefined&&current.phase!=='paused'){
          updateCapture({...current,frames:Math.max(current.frames,event.frames),levels:{...current.levels,...event.levels}})
        }
      }
      if(event.kind==='insights'&&id&&event.insights){
        const runtime=event.insights
        setLiveInsights(all=>({...all,[id]:runtime}))
      }
      if(event.kind==='translation'&&id&&event.translation){
        const runtime=event.translation
        setTranslations(all=>({...all,[id]:runtime}))
      }
      if(event.kind==='activity'&&id&&event.operation){
        const operation=event.operation
        setActivities(all=>{
          const next={...(all[id]??{})}
          if(!event.message&&event.delta===undefined)delete next[operation]
          else {
            const previous=next[operation]??{message:'',delta:''}
            next[operation]={message:event.message??previous.message,delta:operation.startsWith('asr:')?(event.delta??previous.delta):previous.delta+(event.delta??'')}
          }
          return {...all,[id]:next}
        })
      }
    })
  },[loadMeetings,notify,refresh,updateCapture])
  useEffect(()=>{
    const q=query.trim()
    if(!q){setSearch([]);return}
    let current=true
    const timer=setTimeout(()=>void go('meeting:search',q).then(items=>{if(current)setSearch(items)}).catch(err=>notify(errorText(err),true)),160)
    return()=>{current=false;clearTimeout(timer)}
  },[query,notify])
  useEffect(()=>{
    document.documentElement.dataset.theme=settings?.theme??'system'
  },[settings?.theme])
  useEffect(()=>{
    const handler=(event:KeyboardEvent)=>{
      if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='n'){event.preventDefault();if(loaded)setDialog('create')}
      if((event.metaKey||event.ctrlKey)&&event.code==='Backslash'){event.preventDefault();setSideVisible(value=>!value)}
      if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='f'){event.preventDefault();setSideVisible(true);requestAnimationFrame(()=>document.getElementById('meeting-search')?.focus())}
    }
    window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler)
  },[loaded])

  const current=detail?.meeting
  const activeTitle=capture?.id===current?.id?current?.title:meetings.find(item=>item.id===capture?.id)?.title
  const activity=activities[current?.id??'']??{}
  useEffect(()=>{
    if(!browserEdition||!capture)return
    const id=capture.id
    const timer=setInterval(()=>webCaptureAlive(id),4000)
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''}
    window.addEventListener('beforeunload',warn)
    return ()=>{clearInterval(timer);window.removeEventListener('beforeunload',warn)}
  },[capture?.id])

  const start=async (mode:Mode,live:boolean,device:string,removeEcho:boolean,agentDestination?:ModelDestination,translationDestination?:ModelDestination)=>{
    if(!current)return
    const id=current.id
    setBusy(true)
    updateCapture({id,mode,phase:'starting',frames:Math.round(current.durationMs*16),levels:{}})
    let prepared=false
    let input:CaptureInput|undefined
    try{
      if(browserEdition||windowsDesktop)input=await captureInput(mode,device,browserEdition)
      const state=await go('capture:prepare',id,mode,live,device,removeEcho,agentDestination)
      prepared=true
      if(input || mode==='mic'){
        input??=await captureInput('mic',device,false)
        mic.current=await MicCapture.start(id,input,state.offsetFrame,state.streaming,(frames,levels)=>{
          const current=captureRef.current
          if(current?.id===id)updateCapture({...current,frames,levels})
        },problem=>void run(()=>go('capture:stop',id,problem)))
        await go('capture:ready',id)
        await mic.current.command('resume')
      }
      updateCapture({id,mode,phase:'recording',frames:Math.max(captureRef.current?.frames??0,state.offsetFrame),levels:captureRef.current?.levels??{}})
      setDialog(null)
      setPreferred(undefined)
      if(translationDestination)void run(()=>go('translation:enable',id,true,translationDestination))
    }catch(error){
      input?.stop()
      mic.current?.close();mic.current=null
      if(prepared)await go('capture:stop',id,errorText(error)).catch(()=>{})
      updateCapture(null)
      throw error
    }finally{setBusy(false)}
  }
  const changePhase=async()=>{
    const active=captureRef.current
    if(!active||active.phase==='starting')return
    const next=active.phase==='recording'?'paused':'recording'
    setBusy(true)
    try{
      if(next==='paused')await mic.current?.command('pause')
      await go('capture:phase',active.id,next)
      if(next==='recording')await mic.current?.command('resume')
      const snapshot=captureRef.current
      if(snapshot?.id===active.id)updateCapture({...snapshot,phase:next,levels:{}})
    }catch(error){notify(errorText(error),true);await go('capture:stop',active.id,errorText(error)).catch(()=>{})}
    finally{setBusy(false)}
  }
  const stop=async()=>{
    const active=captureRef.current
    if(!active)return
    setBusy(true)
    let error=''
    try{await mic.current?.command('stop')}catch(err){error=errorText(err)}
    finally{mic.current?.close();mic.current=null}
    await run(()=>go('capture:stop',active.id,error||undefined))
    setBusy(false)
  }
  const showGenerate=(value:DocMode)=>{setMode(value);setDialog('generate')}
  useEffect(()=>{localStorage.setItem('sidebar-collapsed',sideVisible?'0':'1')},[sideVisible])
  useEffect(()=>{localStorage.setItem('assistant-width',String(rightWidth))},[rightWidth])
  const recent=meetings.filter(item=>!item.archived).slice(0,9)
  const gridStyle={'--sidebar':sideVisible?sideWidth+'px':'54px','--assistant':rightVisible?rightWidth+'px':'0px'} as CSSProperties
  const insightRuntime=liveInsights[current?.id??'']??stoppedInsights
  const showQuestions=()=>{setRightVisible(true);setRightTab('questions')}
  const enableInsights=async(token?:string)=>{
    if(!current)return
    try {
      const destination=(settings?.taskDestinations?.analysis??(settings?{baseUrl:settings.llm.baseUrl,model:settings.chatModel.trim()||settings.llm.model}:undefined))
      const runtime=await go('insights:enable',current.id,true,destination,token)
      setLiveInsights(all=>({...all,[current.id]:runtime}))
      showQuestions()
    }catch(error){notify(errorText(error),true);throw error}
  }
  const exportItem=async(format:'minutes'|'md'|'docx'|'txt'|'json'|'wav')=>{
    if(!current)return
    if(format==='minutes'){
      const docs=detail?.meeting.id===current.id?detail.documents.filter(d=>d.mode!=='summary'):[]
      const doc=docs.find(d=>d.id===version)??docs[0]
      if(!doc)return notify('请先生成会议纪要。')
      if(await go('document:word',current.id,doc.id))notify('Word 纪要已保存。')
      return
    }
    if(await go('export:meeting',current.id,format,version||undefined))notify('导出已完成。')
  }

  return <div className={browserEdition?'app web-edition':windowsDesktop?'app win-edition':'app'} style={gridStyle}>
    <div className="titlebar">
      <button className="icon sidebar-toggle" aria-label={sideVisible?'折叠边栏':'展开边栏'} aria-controls="main-sidebar" aria-expanded={sideVisible} title={sideVisible?'折叠边栏':'展开边栏'} onClick={()=>setSideVisible(!sideVisible)}>{sideVisible?<PanelLeftClose size={17}/>:<PanelLeftOpen size={17}/>}</button>
      <div className="titleline"><span className="titlebrand">Meeting Copilot{browserEdition?' · 网页版':''}</span>{current&&<><span className="breadcrumb-slash">/</span><span>{current.title}</span></>}</div>
      <button className="icon theme-settings" aria-label="设置" title="设置" onClick={()=>navigate('settings')}><Gear size={17}/></button>
    </div>
    <div className="app-body">
      {sideVisible?<><aside id="main-sidebar" className="sidebar" aria-label="应用边栏">
        <div className="side-top"><div className="sidebar-brand"><span className="side-mark"><AudioLines size={19}/></span><div><strong>Meeting Copilot</strong><small>投资会议工作台</small></div></div>
        <button className="button primary new-side" onClick={()=>setDialog('create')} disabled={!loaded}><Plus size={16}/>新建会议<kbd>{windowsDesktop?'Ctrl+N':'⌘N'}</kbd></button>
        <label className="searchbox"><Search size={15}/><input id="meeting-search" placeholder="搜索会议或原话" value={query} onChange={e=>{
          selected.current=null;++sequence.current;setDetail(null);setPage('all');setQuery(e.target.value)
        }}/>{query?<button className="icon" aria-label="清除搜索" onClick={()=>setQuery('')}><X size={13}/></button>:<kbd>{windowsDesktop?'Ctrl+F':'⌘F'}</kbd>}</label></div>
        <nav className="nav-items" aria-label="导航">{availableNav.map(({id,label,Icon})=><button key={id} className={!current&&page===id&&!query?'selected':''} onClick={()=>navigate(id)}>
          <Icon size={17}/>{label}{id==='all'&&meetings.some(item=>!item.archived)&&<small>{meetings.filter(item=>!item.archived).length}</small>}</button>)}</nav>
        <div className="recent"><h2>最近会议</h2>
          {recent.length?recent.map(item=><button key={item.id} className={current?.id===item.id?'selected':''} onClick={()=>openMeeting(item.id)} title={item.title}>
            {capture?.id===item.id?<span className="record-dot"/>:<FileText size={14}/>}<span>{item.title}</span></button>):<p>暂无会议记录</p>}</div>
        <div className="side-bottom"><button className="nav-settings" onClick={()=>navigate('settings')}><Gear size={17}/>设置</button><span className="local-line"><span className="local-dot"/> 本地资料库</span></div>
      </aside><ResizeHandle side="left" width={sideWidth} min={182} max={286} onResize={setSideWidth}/></>:
        <nav id="main-sidebar" className="sidebar-rail" aria-label="折叠导航">
          <button className="icon" aria-label="展开边栏" title="展开边栏" onClick={()=>setSideVisible(true)}><PanelLeftOpen size={19}/></button>
          <button className="icon rail-new" aria-label="新建会议" title="新建会议" disabled={!loaded} onClick={()=>setDialog('create')}><Plus size={19}/></button>
          {availableNav.map(({id,label,Icon})=><button className={'icon '+(!current&&page===id?'active':'')} key={id}
            aria-label={label} title={label} onClick={()=>navigate(id)}><Icon size={18}/></button>)}
          <button className="icon rail-settings" aria-label="设置" title="设置" onClick={()=>navigate('settings')}><Gear size={18}/></button>
        </nav>}
      <main className="main">
        {bootError?<Empty icon={<TriangleAlert/>} title="应用启动失败">{bootError}</Empty>:!loaded?<Empty title="正在打开本地资料库…"/>:detail&&current?
          <div className="meeting">
            <header className="meeting-header">
              <div className="meeting-top">
                <button className="icon back" onClick={()=>navigate(page)} aria-label="返回历史会议"><ChevronLeft size={19}/></button>
                <span className={'status-badge '+current.status}><i/>{statusName[current.status]}</span>
                {current.privateMode&&<span className="private"><Shield size={13}/>敏感会议</span>}
                <div className="meeting-actions">
                  <button className={'icon '+(current.starred?'starred':'')} aria-label={current.starred?'取消星标会议':'星标会议'} title="星标会议" aria-pressed={current.starred}
                    onClick={()=>void run(()=>go('meeting:update',current.id,{starred:!current.starred}))}><Star size={17}/></button>
                  <details className="menu"><summary className="button compact"><ArrowDownToLine size={15}/>导出</summary><div className="menu-pop">{([
                    ...(!browserEdition?[['minutes','纪要 Word · 按模板'] as const]:[]),['md','Markdown'],['docx','完整会议 Word · 含逐字稿'],['txt','纯文本 · TXT'],['json','JSON'],['wav','原始音轨 · WAV'],
                  ] as const).map(([format,label])=><button key={format} onClick={e=>{e.currentTarget.closest('details')?.removeAttribute('open');void run(()=>exportItem(format))}}>{label}</button>)}</div></details>
                  <button className="button compact" title="导入录音整理纪要" onClick={()=>setDialog('audio-import')}><Upload size={15}/>导入录音</button>
                  <button className="button primary compact" disabled={current.privateMode||!!activity.generate} onClick={()=>showGenerate('detailed')}><Sparkles size={16}/>生成纪要</button>
                  <details className="menu"><summary className="icon" aria-label="更多会议操作"><MoreHorizontal size={20}/></summary><div className="menu-pop">
                    <button onClick={e=>{e.currentTarget.closest('details')?.removeAttribute('open');setDialog('edit')}}>编辑会议信息</button>
                    {!browserEdition&&<button onClick={e=>{e.currentTarget.closest('details')?.removeAttribute('open');setDialog('agent-settings')}}>本场分析设置</button>}
                    <button onClick={e=>{e.currentTarget.closest('details')?.removeAttribute('open');setDialog('audio-import')}}><Upload size={14}/>导入录音整理纪要</button>
                    <button onClick={e=>{e.currentTarget.closest('details')?.removeAttribute('open');void run(()=>go('meeting:update',current.id,{archived:!current.archived}))}}>{current.archived?'取消归档':'归档会议'}</button>
                    <button className="danger-text" onClick={e=>{e.currentTarget.closest('details')?.removeAttribute('open');setDialog('delete')}}>删除会议</button>
                  </div></details>
                </div>
              </div>
              <h1><button onClick={()=>setDialog('edit')} title="编辑会议标题">{current.title}</button></h1>
              <div className="metadata"><span>{current.type}</span>{current.company&&<span>{current.company}</span>}{current.startedAt&&<span>{localDate(current.startedAt,true)}</span>}
                {current.location&&<span>{current.location}</span>}{current.interviewee&&<span>{current.interviewee}</span>}
                {current.project&&<span>{current.project}</span>}
                {!browserEdition&&<button className="text-button" onClick={()=>setWorkspaceTab('materials')}>{detail.materialCount??0} 份材料</button>}
                <button className="text-button" onClick={showQuestions}>问题清单{current.agenda?.length?' · '+current.agenda.filter(q=>!q.done).length+' 待问':''}</button>
                {insightRuntime.enabled&&<span>{settings?.taskDestinations?.analysis?.model??(settings?.chatModel||settings?.llm.model)}</span>}
                {current.tags.split(/[,，、]/).filter(x=>x.trim()).map((tag,i)=><span className="tag" key={tag+i}>{tag.trim()}</span>)}</div>
            </header>
            {detail.warning&&<div className="warning" role="status"><TriangleAlert size={15}/>{detail.warning}</div>}
            <div className="meeting-panes">
              <Workspace recording={capture?.id===current.id&&capture.phase==='recording'} key={current.id} settings={settings} detail={detail} currentTime={capture?.id===current.id?capture.frames/16:position} seek={seek} notify={notify}
                tab={workspaceTab} onTab={setWorkspaceTab} activity={activity} generate={showGenerate} version={version} onVersion={setVersion}
                insightRuntime={insightRuntime} onEnable={enableInsights}
                onDisable={()=>run(()=>go('insights:disable',current.id))} onRetry={()=>run(()=>go('insights:retry',current.id))} onQuestions={showQuestions}
                onImport={()=>setDialog('audio-import')}/>
              {rightVisible?<><ResizeHandle width={rightWidth} min={230} max={650} side="right" label="调整笔记与会议助手宽度" onResize={setRightWidth}/>
                <RightPanel settings={settings} key={current.id} detail={detail} activity={activity} seek={seek} run={run} notify={notify} tab={rightTab} onTab={setRightTab} onClose={()=>setRightVisible(false)} insightRuntime={insightRuntime}
                  translation={translations[current.id]??stoppedInsights} onSummary={()=>setWorkspaceTab('summary')}/></>
                :<button className="icon reopen-assistant" aria-label="展开会议助手" title="展开会议助手" onClick={()=>setRightVisible(true)}><PanelRightOpen size={19}/></button>}
            </div>
            <Playback key={current.id} detail={detail} request={request} onPosition={setPosition} onError={value=>notify(value,true)}/>
          </div>:page==='settings'?(settings?<SettingsPage settings={settings} initial={guide?.initial} onBack={guide?()=>navigate('setup'):undefined} onSave={setSettings} notify={notify}/>:
          <Empty icon={<Gear/>} title="正在读取服务设置">{windowsDesktop?'正在读取当前 Windows 账户的加密配置。':'如 macOS 显示钥匙串提示，请完成授权。'}</Empty>):
          !browserEdition&&(page==='setup'||page==='all'&&!query.trim()&&!meetings.length)?
            <Setup first={!meetings.length} settings={settings} initial={guide} onBack={()=>navigate('all')}
              onConfigure={(scenario,privateMode,initial)=>{setGuide({scenario,privateMode,initial});navigate('settings')}}
              onCreate={(scenario,privateMode)=>{setGuide({scenario,privateMode});setDialog('guided-create')}}/>:
          page==='knowledge'&&!browserEdition?<LocalLibrary notify={notify}/>:
          page==='templates'||page==='dictionary'?<Resources kind={page} templates={templates} notify={notify} onChange={loadTemplates}/>:
            <Library onImport={()=>run(async()=>{
              const id=await go('capture:import-new')
              if(!id)return
              if(selected.current){notify('已导入到「全部会议」，可稍后打开转写。');return}
              openMeeting(id)
              setDialog('audio-import')
            })} onSetup={()=>navigate('setup')} page={page} meetings={meetings} query={query.trim()} results={search} onOpen={openMeeting} onNew={()=>setDialog('create')}/>}
      </main>
    </div>
    <RecorderBar capture={capture} busy={busy} title={activeTitle??''} onStart={current?()=>setDialog('capture'):undefined}
      onPhase={()=>void changePhase()} onStop={()=>void stop()} onReturn={()=>{if(capture)openMeeting(capture.id)}}
      onTool={browserEdition?undefined:(tool)=>{
        if(!capture)return
        openMeeting(capture.id)
        setWorkspaceTab(tool==='screenshot'?'screenshots':'summary')
        if(tool==='analyse'&&liveInsights[capture.id]?.enabled)void run(()=>go('insights:retry',capture.id))
      }}/>
    {message&&<aside role={message.error?'alert':'status'} className={'toast '+(message.error?'bad':'')}>{message.error?<TriangleAlert size={18}/>:<Check size={18}/>}<span>{message.text}</span><button className="icon" aria-label="关闭消息" onClick={()=>setMessage(null)}><X size={15}/></button></aside>}
    {(dialog==='guided-create'||dialog==='create'||dialog==='edit'&&current)&&<MeetingForm initial={dialog==='edit'?current!:{...emptyMeeting(),privateMode:dialog==='guided-create'&&!!guide?.privateMode}} isNew={dialog!=='edit'} templates={templates} onDismiss={()=>setDialog(null)}
      onSubmit={async fields=>{
        if(dialog==='create'||dialog==='guided-create'){
          const value=await go('meeting:create',fields)
          setQuery('');setPage('all');setGuide(undefined)
          if(dialog==='guided-create'&&guide){
            const id=value.meeting.id
            selected.current=id;++sequence.current
            setDetail(value);setWorkspaceTab('notes');setRightTab('transcript');setPosition(0);setRequest(null);setVersion('')
            setPreferred(guide.scenario==='import'?undefined:guide.scenario)
            setDialog(guide.scenario==='import'?'audio-import':'capture')
            return
          }
          openMeeting(value.meeting.id)
          if(value.meeting.agenda?.length)showQuestions()
        }
        else if(current)await go('meeting:update',current.id,fields)
        setDialog(null)
      }}/>}
    {dialog==='capture'&&current&&<CaptureForm preferred={preferred} meetingId={current.id} settings={settings} sensitive={current.privateMode} onClose={()=>{setPreferred(undefined);setDialog(null)}} onStart={start}/>}
    {dialog==='audio-import'&&detail&&<AudioImportForm key={detail.meeting.id} detail={detail} settings={settings} progress={activity['asr-progress']?.message} notify={notify} onClose={()=>setDialog(null)} onGenerate={()=>{
      refresh(detail.meeting.id);showGenerate('detailed')
    }}/>}
    {dialog==='agent-settings'&&current&&<MeetingSettingsDialog meeting={current} notify={notify} onClose={()=>setDialog(null)}/>}
    {dialog==='generate'&&detail&&<GenerateForm detail={detail} templates={templates} initialMode={mode} onClose={()=>setDialog(null)} onRun={(id,chosen,custom,word)=>{
      const meeting=detail.meeting.id
      setDialog(null);setVersion('');setWorkspaceTab(chosen==='summary'?'summary':'doc')
      void run(async()=>{
        const result=await go('ai:generate',meeting,id,chosen,custom,true)
        if(!result)return
        if(selected.current===meeting)setVersion(result.id)
        notify('已保存新纪要版本。')
        if(word&&await go('document:word',meeting,result.id))notify('Word 纪要已保存。')
      })
    }}/>}
    {dialog==='delete'&&current&&<Modal title="删除会议" onClose={()=>{if(!busy)setDialog(null)}}>
      <div className="form-body"><p>要删除「{current.title}」及关联录音、转写、笔记和纪要吗？</p></div>
      <footer className="modal-actions"><button className="button" disabled={busy} onClick={()=>setDialog(null)}>取消</button><button className="button danger" disabled={busy} onClick={async()=>{
        setBusy(true);try{await go('meeting:delete',current.id);setDialog(null);navigate(page);notify('会议已删除。')}catch(err){notify(errorText(err),true)}finally{setBusy(false)}
      }}>删除会议</button></footer></Modal>}
  </div>
}

createRoot(document.getElementById('root')!).render(<App/>)
