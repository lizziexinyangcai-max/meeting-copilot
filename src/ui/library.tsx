import { useEffect, useState } from 'react'
import { Archive, AudioLines, BookOpen, ChevronRight, FileText, FolderClosed, Plus, Search, ShieldCheck, Star, Upload } from 'lucide-react'
import { TermPacks } from './vocabulary'
import { DevicePanel } from './setup'
import { FeishuConfiguration } from './feishu'
import { Models } from './models'
import { GlobalAgentSettings } from './agent-settings'
import { browserEdition, windowsDesktop, importDesktopLibrary } from '../web/client'
import { ProviderSettings } from './provider-settings'
import type { DictionaryEntry, Meeting, SearchResult, Settings, Template } from '../shared/types'
import { clock, Empty, errorText, go, localDate, Modal, statusName, type Notify } from './base'

export type LibraryPage='all'|'starred'|'archive'|'projects'|'dictionary'|'templates'|'settings'|'knowledge'|'setup'
export function Library({page,meetings,query,results,onOpen,onNew,onSetup,onImport}:{
  onSetup:()=>void;onImport:()=>Promise<void>
  page:LibraryPage;meetings:Meeting[];query:string;results:SearchResult[];onOpen:(id:string,time?:number,source?:SearchResult['source'])=>void;onNew:()=>void
}) {
  const [project,setProject]=useState('')
  const [importing,setImporting]=useState(false)
  useEffect(()=>setProject(''),[page])
  const items=meetings.filter(m=>page==='archive'?m.archived:page==='starred'?m.starred&&!m.archived:page==='projects'?m.project===project&&!m.archived:!m.archived)
  const projects=[...new Set(meetings.filter(item=>!item.archived&&item.project).map(item=>item.project))]
  const heading=query?'搜索结果':page==='starred'?'星标会议':page==='archive'?'已归档':page==='projects'?'项目知识库':'全部会议'
  return <section className="library" aria-label={heading}>
    <header className="library-header"><div className="brand-mark"><AudioLines size={22}/></div>
      <div><h1>{heading}</h1><p>{query?'“'+query+'”':page==='projects'?'按关联项目查看会议记录。':'在本机创建、查找和回顾会议。'}</p></div>
      <div className="inline-actions library-tools">
        {!browserEdition&&page==='all'&&!query&&<button className="button" onClick={onSetup}><ShieldCheck size={16}/>会前检查</button>}
        {!browserEdition&&page==='all'&&!query&&<button className="button" disabled={importing} title="从录音创建会议，先保存到本机，确认后再转写"
          onClick={async()=>{setImporting(true);try{await onImport()}finally{setImporting(false)}}}>
          <Upload size={16}/>{importing?'正在导入…':'导入录音'}</button>}
        <button className="button primary" onClick={onNew}><Plus size={16}/>新建会议</button>
      </div></header>
    {query?results.length?<div className="meeting-list">{results.map((r,index)=><button className="meeting-row search-row" key={r.id+'-'+index}
      onClick={()=>onOpen(r.id,r.timestamp??undefined,r.source)}><span className="row-icon"><Search size={16}/></span>
      <span className="row-main"><strong>{r.title}</strong><small>{r.snippet}</small></span>{r.timestamp!==null&&<span className="timestamp">{clock(r.timestamp)}</span>}<ChevronRight size={16}/></button>)}</div>
      :<Empty icon={<Search size={24}/>} title="没有找到匹配内容">可以按标题、人物、公司、标签、逐字稿或纪要搜索。</Empty>
    :page==='projects'&&!project?projects.length?<div className="meeting-list">{projects.map(name=><button key={name} className="meeting-row" onClick={()=>setProject(name)}>
      <span className="row-icon"><FolderClosed size={17}/></span><span className="row-main"><strong>{name}</strong><small>{meetings.filter(item=>item.project===name&&!item.archived).length} 场会议</small></span><ChevronRight size={16}/></button>)}</div>
      :<Empty icon={<FolderClosed size={24}/>} title="还没有关联项目">新建或编辑会议时，填写关联项目名称即可归类。</Empty>
    :items.length?<>{project&&<button className="text-button project-back" onClick={()=>setProject('')}>← 所有项目 · {project}</button>}
      <div className="meeting-list">{items.map(m=><button className="meeting-row" key={m.id} onClick={()=>onOpen(m.id)}>
        <span className="row-icon">{m.archived?<Archive size={17}/>:<FileText size={17}/>}</span>
        <span className="row-main"><strong>{m.title}{m.starred&&<Star fill="currentColor" size={12}/>}</strong>
          <small>{[m.company,m.type,localDate(m.startedAt),m.tags].filter(Boolean).join(' · ')}</small></span>
        <span className={'status-badge '+m.status}><i/>{statusName[m.status]}</span><ChevronRight size={16}/></button>)}</div></>
    :<div className="welcome"><div className="welcome-art" aria-hidden="true"><FileText size={48} strokeWidth={1.05}/><span><AudioLines size={22}/></span></div>
      <h2>{page==='starred'?'暂无星标会议':page==='archive'?'暂无归档会议':'新建你的第一场会议'}</h2>
      <p>{page==='starred'?'在会议标题旁点击星标，方便日后回查。':page==='archive'?'归档后的会议会出现在这里。':'创建会议后即可录音、记录笔记和导入已有音频。'}</p>
      {page==='all'&&<button className="button primary" onClick={onNew}><Plus size={16}/>新建会议</button>}</div>}
  </section>
}

function Updates({notify}:{notify:Notify}){
  const [automatic,setAutomatic]=useState<boolean>()
  const [transfer,setTransfer]=useState({percent:-1,message:'',canPause:false})
  const progress=transfer.percent
  useEffect(()=>{void go('app:update-pref').then(setAutomatic).catch(()=>{})},[])
  useEffect(()=>{
    let active=true
    const poll=()=>void go('app:update-progress').then(next=>{if(active)setTransfer(next)}).catch(()=>{})
    poll()
    const timer=setInterval(poll,progress>=0?500:2500)
    return ()=>{active=false;clearInterval(timer)}
  },[progress>=0])
  async function download(version:string){
    setTransfer({percent:0,message:'正在核对版本',canPause:false})
    try{const message=await go('app:update-now',version);if(message)notify(message)}
    catch(e){notify(errorText(e),true)}finally{setTransfer({percent:-1,message:'',canPause:false})}
  }
  const [checking,setChecking]=useState(false)
  const [result,setResult]=useState<{current:string;latest:string;available:boolean;asset:string}>()
  const open=(version?:string)=>void go('app:release',version).catch(e=>notify(errorText(e),true))
  return <section className="settings-section"><h2>应用更新</h2>
    <label className="check"><input type="checkbox" disabled={automatic===undefined} checked={!!automatic} onChange={e=>void go('app:update-pref',e.target.checked).then(setAutomatic).catch(e=>notify(errorText(e),true))}/>启动时自动检查 GitHub 正式版</label>
    <p>检查时不发送会议资料。确认后才下载并校验。{windowsDesktop?'安装版自动重启，便携版请解压到新目录。':'打开 DMG 后，请退出旧版并拖入应用程序目录替换。'}同机同账户沿用本地设置，建议先备份。</p>
    <p>下载中断后，重新检查更新并确认即可续传同一版本。</p>
    {progress>=0&&<div className="inline-actions"><span role="status">{transfer.message} <progress value={progress} max="100"/> {progress}%</span>
      {transfer.canPause&&<button className="text-button" onClick={()=>void go('app:update-pause').catch(e=>notify(errorText(e),true))}>暂停下载</button>}</div>}
    <div className="inline-actions"><button className="button compact" disabled={checking||progress>=0} onClick={async()=>{
      setChecking(true);setResult(undefined)
      try{setResult(await go('app:updates'))}catch{notify('无法检查更新，请稍后重试或打开 GitHub 发行页。',true)}finally{setChecking(false)}
    }}>{checking?'正在检查…':'检查更新'}</button>
    <button className="text-button" onClick={()=>open()}>GitHub 发行页 ↗</button></div>
    {result&&<p role="status">当前 v{result.current} · {result.available?'发现新版 v'+result.latest:'暂无更新的正式版'}
      {result.asset&&<>　<button className="button primary compact" disabled={progress>=0} onClick={()=>void download(result.latest)}>更新到 v{result.latest}</button></>}</p>}
  </section>
}

export function SettingsPage({settings,notify,onSave,onBack,initial}: {initial?:string;onBack?:()=>void;settings:Settings;notify:Notify;onSave:(value:Settings)=>void}) {
  const [busy,setBusy]=useState(false)
  const [retrying,setRetrying]=useState(false)
  const {credentialAccess}=settings
  return <section className="admin service-admin"><header>{onBack&&<button className="text-button setup-back" onClick={onBack}>← 返回会前检查</button>}<h1>{onBack?'配置智能服务':'设置'}</h1><p>文字和语音可以使用不同平台。无需充值也能在本机录音、记笔记。</p></header>
    {credentialAccess&&<div className="notice settings-access" role="status">
      <ShieldCheck size={18}/><span>{credentialAccess==='keychain-unavailable'
        ?windowsDesktop?'无法解密已保存的 API Key。请使用原 Windows 账户登录后重试。':'钥匙串暂不可用。已有 API Key 会保留，解锁钥匙串或在系统弹窗里授权后重试。'
        :'无法读取本地加密配置。请检查应用资料目录权限后重试。'}</span>
      <button type="button" className="button compact" disabled={retrying} onClick={async()=>{
        setRetrying(true)
        try {
          const next=await go('settings:get')
          onSave(next)
          if(!next.credentialAccess)notify('已重新读取 API 配置。')
        }catch(error){notify(errorText(error),true)}finally{setRetrying(false)}
      }}>{retrying?'正在读取…':'重试读取'}</button>
    </div>}
    {!browserEdition&&!onBack&&<Updates notify={notify}/>}
    <ProviderSettings settings={settings} initial={initial} onBack={onBack} notify={notify} onSave={onSave}/>
    {!browserEdition&&<><GlobalAgentSettings notify={notify}/><Models notify={notify} onRefresh={async()=>onSave(await go('settings:get'))}/><FeishuConfiguration notify={notify}/></>}
    {browserEdition?<section className="settings-section"><h2>浏览器录音权限</h2><p>在 Chrome 或 Edge 地址栏的网站权限中允许麦克风。共享音频时，按浏览器提示选择带声音的标签页或屏幕。</p></section>:
    <DevicePanel/>}
    {browserEdition&&<section className="settings-section"><h2>导入桌面会议</h2><p>把此 Mac 上桌面版的会议和录音复制到空白的网页资料库。API Key 在网页设置中输入。</p>
      <button className="button" disabled={busy} onClick={async()=>{
        setBusy(true)
        try {await importDesktopLibrary();const next=await go('settings:get');onSave(next);notify('桌面资料已复制。')}
        catch(error){notify(errorText(error),true)}
        finally{setBusy(false)}
      }}>导入桌面资料</button>
    </section>}
    <section className="settings-section"><h2>备份与恢复</h2><p>备份会议资料和音频。恢复会保留当前资料的一份副本，凭据留在本机。</p>
      <div className="inline-actions">{(['create','restore'] as const).map(action=><button className="button" key={action} disabled={busy} onClick={async()=>{
        setBusy(true);try{if(await go(action==='create'?'backup:create':'backup:restore'))notify(action==='create'?'备份已完成。':'备份恢复完成。')}
        catch(err){notify(errorText(err),true)}finally{setBusy(false)}
      }}>{action==='create'?'创建备份':'恢复备份'}</button>)}</div></section>
  </section>
}

const emptyTerm:DictionaryEntry={id:'',term:'',aliases:'',category:'技术术语',project:'',replacement:''}
const categories=['公司名称','人物姓名','投资机构','技术术语','产品名称','英文缩写','常见识别错误']
type Edit = {type:'term';item:DictionaryEntry} | {type:'template';item:Template} | {type:'bulk'}
export function Resources({kind,templates,notify,onChange}:{
  kind:'templates'|'dictionary';templates:Template[];notify:Notify;onChange:()=>void
}) {
  const [terms,setTerms]=useState<DictionaryEntry[]>([])
  const [edit,setEdit]=useState<Edit|null>(null)
  const [bulk,setBulk]=useState('')
  const [pending,setPending]=useState(false)
  const [remove,setRemove]=useState<{id:string;name:string}|null>(null)
  const load=()=>void go('dictionary:list').then(setTerms).catch(err=>notify(errorText(err),true))
  useEffect(load,[])
  const dictionary=kind==='dictionary'
  const items=dictionary?terms.map(t=>({id:t.id,head:t.term,sub:[t.category,t.project||'全局词库',t.aliases].filter(Boolean).join(' · '),term:t}))
    :templates.map(t=>({id:t.id,head:t.name,sub:t.wordLayout?'Word 版式 · '+t.wordLayout.name:t.prompt,template:t}))
  const refresh=()=>{load();onChange()}
  return <section className="admin"><header className="admin-actions"><div><h1>{dictionary?'专业词库':'纪要模板'}</h1><p>{dictionary?'维护 ASR 热词，按项目或全局使用。校正规则供手工核对。':'管理用于生成纪要的 Prompt。'}</p></div>
    {dictionary&&<button className="button" onClick={()=>{setBulk('');setEdit({type:'bulk'})}}><Upload size={15}/>批量导入</button>}
    <button className="button primary" onClick={()=>setEdit(dictionary?{type:'term',item:{...emptyTerm}}:{type:'template',item:{id:'',name:'',prompt:'',builtin:false}})}><Plus size={16}/>{dictionary?'添加词条':'新建模板'}</button></header>
    {dictionary&&<TermPacks terms={terms} notify={notify} refresh={refresh}/>}
    <div className="resource-list">{items.map(item=><article key={item.id} className="meeting-row">
      <span className="row-icon"><BookOpen size={17}/></span><span className="row-main"><strong>{item.head}</strong><small>{item.sub}</small></span>
      {'template' in item&&item.template.builtin?
        <button className="button compact" onClick={()=>setEdit({type:'template',item:{...item.template,id:'',name:item.head+' · 副本',builtin:false}})}>复制</button>
        :<><button className="button compact" onClick={()=>setEdit('term' in item?{type:'term',item:item.term}:{type:'template',item:item.template})}>编辑</button>
        {'template' in item&&<button className="button compact" onClick={()=>setEdit({type:'template',item:{...item.template,id:'',name:item.head+' · 副本'}})}>复制</button>}
        <button className="text-button danger-text" onClick={()=>setRemove({id:item.id,name:item.head})}>删除</button></>}
    </article>)}</div>
    {!items.length&&<Empty icon={<BookOpen size={23}/>} title="专业词库为空">添加公司、人物和技术术语，可为 ASR 提供上下文。</Empty>}
    {edit&&<Modal title={edit.type==='bulk'?'批量导入热词':edit.type==='term'?'编辑专业词条':'编辑纪要模板'} onClose={()=>{if(!pending)setEdit(null)}}>
      <form onSubmit={async e=>{
        e.preventDefault();setPending(true)
        try{
          if(edit.type==='term')await go('dictionary:save',[edit.item])
          else if(edit.type==='template')await go('template:save',edit.item)
          else {
            const entries=bulk.split(/\r?\n/).map(line=>{
              const [term,aliases='',category='',project='']=line.split('\t')
              return {...emptyTerm,term:term.trim(),aliases:aliases.trim(),category:category.trim()||emptyTerm.category,project:project.trim()}
            }).filter(item=>item.term)
            if(!entries.length)throw Error('请先输入要导入的词条。')
            await go('dictionary:save',entries)
          }
          setEdit(null);refresh();notify('已保存。')
        }catch(err){notify(errorText(err),true)}finally{setPending(false)}
      }}>
      <div className="form-body">
        {edit.type==='bulk'&&<label className="field">每行一个词条。可用 Tab 分隔别名、类别和项目。<textarea autoFocus required rows={7} value={bulk}
          onChange={e=>setBulk(e.target.value)} placeholder={'HBM\nHarmonic Drive\nARR'}/></label>}
        {edit.type==='term'&&<><label className="field">专业术语<input required autoFocus value={edit.item.term} onChange={e=>setEdit({...edit,item:{...edit.item,term:e.target.value}})}/></label>
          <label className="field">类别<select value={edit.item.category} onChange={e=>setEdit({...edit,item:{...edit.item,category:e.target.value}})}>{categories.map(x=><option key={x}>{x}</option>)}</select></label>
          <label className="field">别名（用逗号分隔）<input value={edit.item.aliases} onChange={e=>setEdit({...edit,item:{...edit.item,aliases:e.target.value}})}/></label>
          <label className="field">关联项目（留空表示全局）<input value={edit.item.project} onChange={e=>setEdit({...edit,item:{...edit.item,project:e.target.value}})}/></label>
          <label className="field">人工校正参考<input value={edit.item.replacement} onChange={e=>setEdit({...edit,item:{...edit.item,replacement:e.target.value}})}/></label></>}
        {edit.type==='template'&&<><label className="field">名称<input required autoFocus value={edit.item.name} onChange={e=>setEdit({...edit,item:{...edit.item,name:e.target.value}})}/></label>
          <label className="field">生成指令<textarea required maxLength={72000} rows={8} value={edit.item.prompt} onChange={e=>setEdit({...edit,item:{...edit.item,prompt:e.target.value}})}/></label>
          {!browserEdition&&<><div className="inline-actions">
            <button className="button compact" type="button" disabled={pending} onClick={async()=>{
              setPending(true)
              try{const wordLayout=await go('template:pick-word');if(wordLayout)setEdit(existing=>existing?.type==='template'?{...existing,
                item:{...existing.item,wordLayout,name:existing.item.name||wordLayout.name.replace(/\.docx$/i,'')}}:existing)}
              catch(err){notify(errorText(err),true)}finally{setPending(false)}
            }}>上传 Word 版式</button>
            <button className="button compact" type="button" disabled={pending} onClick={async()=>{
              setPending(true)
              try{const prompt=await go('template:pick-instructions');if(prompt)setEdit(existing=>existing?.type==='template'?{...existing,item:{...existing.item,prompt}}:existing)}
              catch(err){notify(errorText(err),true)}finally{setPending(false)}
            }}>从文件载入指令</button>
          </div>
          {edit.item.wordLayout&&<p className="muted">{edit.item.wordLayout.name} · 正文 {edit.item.wordLayout.body?.eastAsia??edit.item.wordLayout.body?.font??'默认字体'}
            {edit.item.wordLayout.body?.size&&' '+edit.item.wordLayout.body.size/2+' pt'}
            <button type="button" className="text-button" disabled={pending} onClick={()=>setEdit({...edit,item:{...edit.item,wordLayout:undefined}})}>移除版式</button>
          </p>}</>}</>}
      </div><footer className="modal-actions"><button className="button" type="button" onClick={()=>setEdit(null)} disabled={pending}>取消</button><button className="button primary" disabled={pending}>保存</button></footer></form>
    </Modal>}
    {remove&&<Modal title={dictionary?'删除词条':'删除模板'} onClose={()=>{if(!pending)setRemove(null)}}>
      <div className="form-body"><p>删除「{remove.name}」？</p></div>
      <footer className="modal-actions"><button className="button" disabled={pending} onClick={()=>setRemove(null)}>取消</button><button className="button danger" disabled={pending} onClick={async()=>{
        setPending(true);try{await go(dictionary?'dictionary:delete':'template:delete',remove.id);setRemove(null);refresh()}catch(err){notify(errorText(err),true)}finally{setPending(false)}
      }}>删除</button></footer>
    </Modal>}
  </section>
}
