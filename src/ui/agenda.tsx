import {useState} from 'react'
import {browserEdition} from '../web/client'
import type {AgendaItem,Meeting,Settings} from '../shared/types'
import {agendaLines,similarQuestion} from '../shared/diligence'
import {errorText,go,Modal,type Notify} from './base'

export function chatTarget(settings:Settings|null){
  return settings?.taskDestinations?.chat??(settings?{baseUrl:settings.llm.baseUrl,model:settings.chatModel.trim()||settings.llm.model}:undefined)
}

export function AgendaInput({value,onChange,busy,setBusy}:{value:string;onChange:(s:string)=>void;busy:boolean;setBusy:(v:boolean)=>void}){
  const [error,setError]=useState('')
  const accept=browserEdition?'.txt,.md,.csv':'.txt,.md,.csv,.docx,.xlsx,.pdf'
  async function read(file:File){
    setError('');setBusy(true)
    try{
      if(file.size>20*1024*1024)throw Error('文件不能超过 20 MB。')
      const bytes=await file.arrayBuffer()
      const text=browserEdition?new TextDecoder('utf-8',{fatal:true}).decode(bytes):await go('agenda:read',file.name,bytes)
      if(!text.trim())throw Error('没有找到问题，请粘贴文字。')
      onChange(agendaLines(value+'\n'+text).map(x=>x.text).join('\n'))
    }catch(e){setError(errorText(e))}finally{setBusy(false)}
  }
  return <div className="agenda-input">
    <label className="field">会前问题清单<textarea rows={5} disabled={busy} value={value} onChange={e=>onChange(e.target.value)}
      placeholder={'每行一个问题或主题，例如\n过去一年客户续约率是多少？\n按金额计算的留存率有何不同？'}/></label>
    <label className="button compact">导入问题清单<input type="file" hidden accept={accept} disabled={busy} onChange={e=>{
      const file=e.target.files?.[0];e.target.value='';if(file)void read(file)
    }}/></label> <small className="muted">{accept.replaceAll('.', '').toUpperCase().replaceAll(',',' · ')}　只在本机提取文字</small>
    {error&&<p className="form-error" role="alert">{error}</p>}
  </div>
}

export function Agenda({meeting,settings,notify}:{meeting:Meeting;settings:Settings|null;notify:Notify}){
  const items=meeting.agenda??[]
  const [draft,setDraft]=useState<string|null>(null)
  const [allowed,setAllowed]=useState(false)
  const [suggested,setSuggested]=useState<string[]>([])
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const target=chatTarget(settings)
  const save=async(next:AgendaItem[])=>{
    setBusy(true)
    try{await go('meeting:update',meeting.id,{agenda:next});setDraft(null)}
    catch(e){notify(errorText(e),true)}finally{setBusy(false)}
  }
  const expand=async()=>{
    if(!draft||!target||meeting.privateMode||!allowed)return
    setError('');setBusy(true)
    try{
      const pending=agendaLines(draft,items).filter(item=>!item.done)
      if(!pending.length)throw Error('请先输入一个待问问题或主题。')
      const result=await go('ai:expand',meeting.id,pending.map(x=>x.text).join('\n'),true,target)
      const current=agendaLines(draft,items)
      const fresh=result.filter(text=>!current.some(item=>similarQuestion(item.text,text)))
      if(!fresh.length)throw Error('这些问题已在清单中，请补充一个新的角度。')
      setSuggested(fresh);setAllowed(false)
    }catch(e){setError(errorText(e))}finally{setBusy(false)}
  }
  return <section className="agenda-card">
    <div className="inline-actions"><strong>我的问题 {items.length?items.filter(x=>x.done).length+' / '+items.length:''}</strong>
    <button className="button compact" disabled={busy} onClick={()=>{
      setDraft(items.map(x=>x.text).join('\n'));setError('');setSuggested([]);setAllowed(false)
    }}>{items.length?'编辑与扩展':'导入或扩展问题'}</button></div>
    {items.map((item,i)=><label className="check" key={item.text}>
      <input type="checkbox" checked={item.done} disabled={busy} onChange={()=>void save(items.map((row,n)=>n===i?{...row,done:!row.done}:row))}/>
      <span>{item.text}</span></label>)}
    {draft!==null&&<Modal title="准备尽调问题" onClose={()=>{if(!busy)setDraft(null)}} wide>
      <div className="form-body">
        <AgendaInput value={draft} onChange={v=>{setDraft(v);setAllowed(false)}} busy={busy} setBusy={setBusy}/>
        {meeting.privateMode?<p>敏感会议仅支持本地编辑。</p>:<>
        <label className="check"><input type="checkbox" checked={allowed} disabled={busy||!target} onChange={e=>setAllowed(e.target.checked)}/>
          <span>仅将未勾选的问题发送给 {target?.model} 生成追问<small className="recipient">{target?.baseUrl}</small></span></label>
        <button className="button compact" disabled={!allowed||!draft.trim()||busy} onClick={()=>void expand()}>扩展问题</button></>}
        {suggested.map(item=><div key={item} className="agenda-suggestion"><span>{item}</span>
          <button className="button compact" disabled={busy} onClick={()=>{
            try{
              setDraft(agendaLines(draft+'\n'+item).map(x=>x.text).join('\n'))
              setSuggested(suggested.filter(x=>x!==item));setAllowed(false)
            }catch(e){setError(errorText(e))}
          }}>加入</button></div>)}
        {error&&<p className="form-error" role="alert">{error}</p>}
      </div>
      <footer className="modal-actions"><button className="button" disabled={busy} onClick={()=>setDraft(null)}>取消</button>
        <button className="button primary" disabled={busy} onClick={()=>{try{void save(agendaLines(draft,items))}catch(e){setError(errorText(e))}}}>{busy?'处理中…':'保存清单'}</button>
      </footer>
    </Modal>}
  </section>
}
