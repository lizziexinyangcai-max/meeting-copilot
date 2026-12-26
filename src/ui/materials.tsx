import { useCallback, useEffect, useState } from 'react'
import { FileText, FolderOpen, Plus, Search, Sparkles } from 'lucide-react'
import type { LocalFolder, Material, MaterialBrief, MaterialHit, MaterialPart, MaterialScope, Meeting, ScreenshotAnalysis, Settings } from '../shared/types'
import { Empty, errorText, go, localDate, Modal, type Notify } from './base'

type Catalog = Awaited<ReturnType<typeof status>>
export type Preview = {material:Material;parts:MaterialPart[];image?:string;vision?:ScreenshotAnalysis}
const status=()=>go('knowledge:status')
const kinds={fact:'材料披露',inference:'模型推断',question:'待问问题'}

export function PreviewDialog({preview,onClose}:{preview:Preview;onClose:()=>void}){
  return <Modal title={preview.material.name} wide onClose={onClose}>
    <div className="form-body material-preview">
      <p className="muted">{preview.material.path} · 版本 {preview.material.version} · {localDate(new Date(preview.material.modified).toISOString(),true)}</p>
      {preview.image&&<img src={preview.image} alt={preview.material.name}/>}
      {preview.material.error&&<p className="form-error">{preview.material.error}</p>}
      {preview.parts.map((part,i)=><section key={i}><strong>{part.location}</strong><p>{part.text}</p></section>)}
    </div>
  </Modal>
}

function Rows({items,onOpen,onEdit,onCopy,onRetry}:{items:Material[];onRetry?:(id:string)=>void;onOpen:(id:string)=>void;onEdit?:(item:Material)=>void;onCopy?:(id:string)=>void}){
  return <div className="material-rows">{items.map(item=><article className="material-row" key={item.id}>
    <FileText size={18}/><button className="material-name" type="button" onClick={()=>onOpen(item.id)}><strong>{item.name}</strong>
      <small>{item.path} · {item.type.toUpperCase()} · {Math.ceil(item.size/1024)} KB · 版本 {item.version}</small>
      {item.error&&<small className="danger-text">{item.error}</small>}
    </button>
    {item.error&&onRetry&&<button className="button compact" onClick={()=>onRetry(item.id)}>重新解析</button>}
    {onEdit&&<button className="button compact" onClick={()=>onEdit(item)}>{item.included?'管理':'已排除'}</button>}
    {onCopy&&<button className="button compact" onClick={()=>onCopy(item.id)}>复制到本场</button>}
  </article>)}</div>
}

export function LocalLibrary({notify}:{notify:Notify}){
  const [catalog,setCatalog]=useState<Catalog>()
  const [items,setItems]=useState<Material[]>([])
  const [query,setQuery]=useState('')
  const [preview,setPreview]=useState<Preview>()
  const [editing,setEditing]=useState<LocalFolder>()
  const [removing,setRemoving]=useState<LocalFolder>()
  const [rules,setRules]=useState('')
  const [busy,setBusy]=useState(false)
  const refresh=useCallback(async()=>{
    try{const [state,list]=await Promise.all([status(),go('knowledge:list',query)]);setCatalog(state);setItems(list)}
    catch(error){notify(errorText(error),true)}
  },[query,notify])
  useEffect(()=>{const first=setTimeout(refresh,120);const clock=setInterval(refresh,3000);return ()=>{clearTimeout(first);clearInterval(clock)}},[refresh])
  const act=async(action:()=>Promise<unknown>)=>{
    setBusy(true)
    try{await action();await refresh()}catch(error){notify(errorText(error),true)}finally{setBusy(false)}
  }
  const open=(id:string)=>void go('materials:open',id).then(setPreview).catch(error=>notify(errorText(error),true))
  return <section className="library local-library">
    <header className="library-header"><div className="brand-mark"><FolderOpen size={22}/></div><div><h1>本地资料库</h1><p>在本机查找已授权目录中的文件和原文。</p></div>
      <button className="button primary" disabled={busy} onClick={()=>void act(()=>go('knowledge:add'))}><Plus size={16}/>授权目录</button></header>
    <div className="knowledge-controls">
      <label className="check"><input type="checkbox" checked={catalog?.enabled??false} disabled={!catalog||busy}
        onChange={e=>void act(()=>go('knowledge:settings',e.target.checked,catalog!.automatic))}/>启用本地知识库</label>
      <label className="check"><input type="checkbox" checked={catalog?.automatic??false} disabled={!catalog||busy}
        onChange={e=>void act(()=>go('knowledge:settings',catalog!.enabled,e.target.checked))}/>自动增量索引</label>
      <button className="button compact" disabled={!catalog?.enabled||busy||catalog.scanning} onClick={()=>void act(()=>go('knowledge:scan'))}>{catalog?.scanning?'正在索引…':'刷新索引'}</button>
    </div>
    {catalog?.folders.map(folder=><div className="folder-row" key={folder.id}><FolderOpen size={18}/><div><strong>{folder.path}</strong>
      <small>{folder.error??(folder.scannedAt?'上次索引 '+localDate(folder.scannedAt,true):'等待索引')}{folder.exclusions.length?' · '+folder.exclusions.length+' 条排除规则':''}</small></div>
      <button className="button compact" onClick={()=>{setEditing(folder);setRules(folder.exclusions.join('\n'))}}>排除规则</button>
      <button className="text-button danger-text" onClick={()=>setRemoving(folder)}>撤销授权</button></div>)}
    <label className="field material-search"><span><Search size={14}/> 搜索资料</span><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="按文件名、路径或原文搜索"/></label>
    {items.length?<Rows items={items} onOpen={open}/>:<Empty icon={<FolderOpen size={25}/>} title={query?'没有匹配资料':'暂无可检索的资料'}>授权一个文件夹后，索引会在后台建立。</Empty>}
    {preview&&<PreviewDialog preview={preview} onClose={()=>setPreview(undefined)}/>}
    {editing&&<Modal title="排除文件或目录" onClose={()=>setEditing(undefined)}><div className="form-body">
      <label className="field">每行填写一条文件名、相对路径或扩展名<textarea value={rules} rows={6} placeholder={'旧版\n财务/草稿\n.csv'} onChange={e=>setRules(e.target.value)}/></label></div>
      <footer className="modal-actions"><button className="button primary" disabled={busy} onClick={()=>void act(async()=>{await go('knowledge:exclude',editing.id,rules.split('\n'));setEditing(undefined)})}>保存规则</button></footer></Modal>}
    {removing&&<Modal title="撤销目录授权" onClose={()=>setRemoving(undefined)}><div className="form-body">
      <p>{removing.path} 将退出检索范围，对应索引会被清理。此前生成的简报或已发送给模型的片段仍保留。</p></div>
      <footer className="modal-actions"><button className="button" onClick={()=>setRemoving(undefined)}>取消</button><button className="button primary" disabled={busy}
        onClick={()=>void act(async()=>{await go('knowledge:remove',removing.id);setRemoving(undefined)})}>确认撤销</button></footer></Modal>}
  </section>
}

export function MeetingMaterials({meeting,settings,notify}:{meeting:Meeting;settings:Settings|null;notify:Notify}){
  const id=meeting.id
  const [items,setItems]=useState<Material[]>([])
  const [folders,setFolders]=useState<LocalFolder[]>([])
  const [scope,setScope]=useState<MaterialScope>()
  const [results,setResults]=useState<MaterialHit[]>([])
  const [approved,setApproved]=useState<string[]>([])
  const [brief,setBrief]=useState<MaterialBrief|null>(null)
  const [query,setQuery]=useState('')
  const [preview,setPreview]=useState<Preview>()
  const [editing,setEditing]=useState<Material>()
  const [consenting,setConsenting]=useState(false)
  const [busy,setBusy]=useState(false)
  const [pasted,setPasted]=useState('')
  const [history,setHistory]=useState<Meeting[]>()
  const [historical,setHistorical]=useState<Material[]>([])
  const [evidence,setEvidence]=useState<MaterialHit>()
  const [suggestions,setSuggestions]=useState<{project:string;company:string;reason:string}[]>([])
  const [removeCopy,setRemoveCopy]=useState(false)
  const refresh=useCallback(async()=>{
    const [list,catalog,next,saved]=await Promise.all([go('materials:list',id),status(),go('materials:scope',id),go('materials:brief',id)])
    setItems(list);setFolders(catalog.folders);setScope(next);setBrief(saved)
  },[id])
  const act=async(action:()=>Promise<unknown>)=>{
    setBusy(true)
    try{await action();await refresh()}catch(error){notify(errorText(error),true)}finally{setBusy(false)}
  }
  useEffect(()=>{void refresh().catch(error=>notify(errorText(error),true))},[refresh,notify])
  useEffect(()=>{void go('agent:projects',id).then(setSuggestions).catch(()=>{})},[id,meeting.project,meeting.title,meeting.company])
  const search=async()=>{setResults(await go('materials:search',id,query));setApproved([])}
  const change=(next:MaterialScope)=>void act(async()=>{await go('materials:scope',id,next);setResults([]);setApproved([])})
  const files=(items:File[])=>void act(async()=>{
    for(const file of items){if(file.size>20*1024*1024)throw Error('文件超过 20 MB。');await go('materials:import',id,file.name,await file.arrayBuffer())}
  })
  const open=(item:string)=>void go('materials:open',item).then(setPreview).catch(error=>notify(errorText(error),true))
  const selected=results.filter(item=>approved.includes(item.id))
  const destination=(settings?.taskDestinations?.brief??(settings?{baseUrl:settings.llm.baseUrl,model:settings.chatModel.trim()||settings.llm.model}:undefined))
  return <div className="document-pane materials-pane">
    <div className="work-title"><div><h2>会议材料</h2><span>{items.length} 份本场材料</span></div>
      <button className="button compact" disabled={busy} onClick={()=>void act(()=>go('materials:pick',id))}><Plus size={15}/>导入文件</button></div>
    <div className="material-drop" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(!busy)files([...e.dataTransfer.files])}}>
      <label className="field">拖入文件，或在此粘贴文字和图片<textarea rows={2} value={pasted} onChange={e=>setPasted(e.target.value)}
        onPaste={e=>{const images=[...e.clipboardData.files].filter(item=>item.type.startsWith('image/'));if(images.length){e.preventDefault();if(!busy)files(images)}}}/></label>
      <div className="inline-actions">
        <button className="button compact" disabled={busy||!pasted.trim()} onClick={()=>void act(async()=>{
          await go('materials:import',id,'粘贴文字 '+new Date().toLocaleTimeString('zh-CN').replaceAll(':','-')+'.txt',new TextEncoder().encode(pasted).buffer);setPasted('')
        })}>添加文字</button>
        <button className="button compact" disabled={busy} onClick={()=>void act(async()=>{setHistory((await go('meeting:list')).filter(item=>item.id!==id));setHistorical([])})}>从历史会议选择</button>
      </div>
    </div>
    <Rows items={items} onOpen={open} onRetry={item=>{if(!busy)void act(()=>go('materials:retry',id,item))}} onEdit={item=>{setEditing(item);setRemoveCopy(false)}}/>
    {scope&&<section className="material-section"><div className="work-title"><div><h2>检索范围</h2></div>
      <button className="button compact" disabled={busy} onClick={()=>change({...scope,locked:!scope.locked})}>{scope.locked?'解锁范围':'锁定范围'}</button>
    </div>
      {suggestions.filter(item=>item.project!==meeting.project).map(item=><div className="folder-row" key={item.project}><div><strong>{item.project}</strong><small>{item.reason}</small></div>
        <button className="button compact" disabled={busy} onClick={()=>void act(()=>go('meeting:update',id,{project:item.project,...(meeting.company?{}:{company:item.company})}))}>关联项目</button></div>)}
      <label className="field">资料来源<select disabled={busy||scope.locked} value={scope.mode} onChange={e=>change({...scope,mode:e.target.value as MaterialScope['mode']})}>
        <option value="meeting">仅本场材料</option><option value="library">仅授权目录</option><option value="mixed">本场材料和授权目录</option>
      </select></label>
      {scope.mode!=='meeting'&&folders.map(item=><label className="check" key={item.id}><input type="checkbox" disabled={busy||scope.locked}
        checked={scope.folderIds.includes(item.id)} onChange={e=>change({...scope,folderIds:e.target.checked?[...scope.folderIds,item.id]:scope.folderIds.filter(id=>id!==item.id)})}/>{item.path}</label>)}
      <form className="inline-actions" onSubmit={e=>{e.preventDefault();void act(search)}}>
        <input className="material-query" aria-label="检索资料片段" placeholder="可输入议题，留空查看相关材料" value={query} onChange={e=>setQuery(e.target.value)}/>
        <button className="button compact" disabled={busy}><Search size={14}/>检索片段</button>
      </form>
      {results.map(hit=><label className="material-hit" key={hit.id}><input type="checkbox" disabled={busy||approved.length>=10&&!approved.includes(hit.id)}
        checked={approved.includes(hit.id)} onChange={e=>setApproved(items=>e.target.checked?[...items,hit.id]:items.filter(item=>item!==hit.id))}/>
        <span><strong>{hit.name} · {hit.location} · 版本 {hit.version}</strong><small>{hit.text}</small></span></label>)}
      {results.length>0&&<button className="button primary" disabled={busy||meeting.privateMode||!selected.length||!destination} onClick={()=>setConsenting(true)}><Sparkles size={15}/>生成会前简报</button>}
    </section>}
    {brief&&<section className="material-section"><div className="work-title"><div><h2>会前简报</h2><span>{brief.model} · {localDate(brief.createdAt,true)}</span></div></div>
      {brief.items.map((item,i)=><article className="brief-item" key={i}><strong>{kinds[item.kind]}</strong><p>{item.text}</p>
        {item.refs.map(ref=>{const source=brief.evidence.find(hit=>hit.id===ref);return source&&<button className="text-button" onClick={()=>setEvidence(source)} key={ref}>{source.name} · {source.location}</button>})}
      </article>)}</section>}
    {preview&&<PreviewDialog preview={preview} onClose={()=>setPreview(undefined)}/>}
    {evidence&&<Modal title={evidence.name+' · '+evidence.location} wide onClose={()=>setEvidence(undefined)}><div className="form-body material-preview"><p>{evidence.text}</p></div></Modal>}
    {history&&<Modal title="从历史会议选择材料" wide onClose={()=>setHistory(undefined)}><div className="form-body">
      <label className="field">会议<select defaultValue="" onChange={e=>{const key=e.target.value;if(!key)setHistorical([]);else void go('materials:list',key).then(setHistorical).catch(error=>notify(errorText(error),true))}}>
        <option value="">选择会议</option>{history.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}
      </select></label>
      <Rows items={historical} onOpen={open} onCopy={material=>void act(async()=>{await go('materials:reuse',id,material);setHistory(undefined)})}/>
    </div></Modal>}
    {editing&&<Modal title={editing.name} onClose={()=>setEditing(undefined)}><div className="form-body">
      <label className="field">备注<textarea rows={3} value={editing.notes} onChange={e=>setEditing({...editing,notes:e.target.value})}/></label>
      <label className="check"><input type="checkbox" checked={editing.included} onChange={e=>setEditing({...editing,included:e.target.checked})}/>参与本场检索</label>
      <label className="check"><input type="checkbox" checked={removeCopy} onChange={e=>setRemoveCopy(e.target.checked)}/>移除此会议中的文件副本</label>
    </div><footer className="modal-actions"><button className="button primary" disabled={busy} onClick={()=>void act(async()=>{
      if(removeCopy)await go('materials:remove',id,editing.id)
      else await go('materials:update',id,editing.id,editing.notes,editing.included)
      setEditing(undefined)
    })}>保存</button></footer></Modal>}
    {consenting&&<Modal title="确认发给模型的资料" wide onClose={()=>{if(!busy)setConsenting(false)}}><div className="form-body material-preview">
      <p>发送目标为 {destination?.model}（{destination?.baseUrl}）。本次调用将发送下面选中的 {selected.length} 段原文和来源。</p>
      {selected.map(item=><section key={item.id}><strong>{item.name} · {item.location}</strong><p>{item.text}</p></section>)}
    </div><footer className="modal-actions"><button className="button" disabled={busy} onClick={()=>setConsenting(false)}>取消</button>
      <button className="button primary" disabled={busy||!selected.length||!destination} onClick={()=>void act(async()=>{if(!destination)return;await go('materials:generate',id,selected,true,destination);setConsenting(false)})}>{busy?'正在生成…':'确认发送并生成'}</button></footer></Modal>}
  </div>
}

export function Screenshots({meeting,settings,notify,onInsert}:{meeting:Meeting;settings:Settings|null;notify:Notify;onInsert:(shot:Material)=>void}){
  const id=meeting.id
  const [shots,setShots]=useState<Material[]>([])
  const [sources,setSources]=useState<{id:string;name:string}[]>()
  const [source,setSource]=useState('')
  const [preview,setPreview]=useState<Preview>()
  const [approval,setApproval]=useState(false)
  const [busy,setBusy]=useState(false)
  const model=settings?.taskDestinations?.vision
  const list=useCallback(async()=>setShots((await go('materials:list',id)).filter(item=>item.path==='会议截图')),[id])
  useEffect(()=>{void list().catch(error=>notify(errorText(error),true))},[list,notify])
  const run=async(task:()=>Promise<unknown>)=>{
    setBusy(true)
    try{await task()}catch(error){notify(errorText(error),true)}finally{setBusy(false)}
  }
  return <div className="document-pane">
    <div className="work-title"><div><h2>截图记录</h2><span>截图和 OCR 在本机保存</span></div>
      <button className="button compact" disabled={busy} onClick={()=>void run(async()=>{setSources(await go('screenshots:sources'));setSource('')})}>选择窗口并截图</button>
    </div>
    <Rows items={shots} onOpen={material=>void run(async()=>setPreview(await go('materials:open',material,id)))}/>
    {!shots.length&&<Empty icon={<FileText size={24}/>} title="还没有会议截图">选择演示窗口即可把画面和识别出的文字附到本场会议。</Empty>}
    {sources&&<Modal title="选择截取的窗口或屏幕" onClose={()=>{if(!busy)setSources(undefined)}}>
      <div className="form-body"><label className="field">截图来源<select value={source} onChange={e=>setSource(e.target.value)}>
        <option value="">选择一个来源</option>{sources.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label></div>
      <footer className="modal-actions"><button className="button" onClick={()=>setSources(undefined)} disabled={busy}>取消</button>
        <button className="button primary" disabled={!source||busy} onClick={()=>void run(async()=>{
          const shot=await go('screenshots:take',id,source);setSources(undefined);await list();setPreview(await go('materials:open',shot.id,id))
        })}>{busy?'正在保存…':'保存截图'}</button></footer>
    </Modal>}
    {preview&&<Modal title={preview.material.name} wide onClose={()=>{if(!busy){setPreview(undefined);setApproval(false)}}}>
      <div className="form-body material-preview">
        {preview.image&&<img src={preview.image} alt={preview.material.name}/>}
        {preview.material.error&&<p className="muted">{preview.material.error}</p>}
        {preview.parts.map((part,i)=><section key={i}><strong>{part.location}</strong><p>{part.text}</p></section>)}
        {preview.vision&&<section><strong>模型分析 · {preview.vision.model}</strong><p>{preview.vision.text}</p></section>}
        {approval&&model&&<p>将上方完整截图发送给 {model.model}（{model.baseUrl}）。</p>}
      </div>
      <footer className="modal-actions">
        {preview.image&&<button type="button" disabled={busy} className="button" onClick={()=>onInsert(preview.material)}>插入笔记</button>}
        {!model?<span className="muted">可在任务模型中配置截图分析。</span>:
          <button className="button primary" disabled={busy||meeting.privateMode} onClick={()=>{
            if(!approval){setApproval(true);return}
            void run(async()=>{await go('screenshots:analyse',id,preview.material.id,model,true);setApproval(false);setPreview(await go('materials:open',preview.material.id,id))})
          }}>{busy?'正在分析…':approval?'确认发送截图':'分析截图'}</button>}
      </footer>
    </Modal>}
  </div>
}
