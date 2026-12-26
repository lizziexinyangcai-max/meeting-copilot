import { useEffect, useRef, type ReactNode } from 'react'
import { AudioLines, X } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { CitationMap, DesktopApi, MeetingFields, MeetingStatus, Source } from '../shared/types'

import { browserApi, browserEdition } from '../web/client'

declare global { interface Window { copilot: DesktopApi } }
export const api = window.copilot ?? (browserEdition ? browserApi() : undefined as unknown as DesktopApi)
export const go = api.invoke
export const sourceName: Record<Source,string> = {mic:'麦克风',system:'系统音频',import:'导入音频'}
export const statusName: Record<MeetingStatus,string> = {
  new:'未开始',recording:'录音中',paused:'已暂停',processing:'转写中',review:'待核对',done:'已完成',failed:'处理失败',
}
export const meetingTypes = ['项目路演','技术尽调','商业尽调','专家访谈','投后会议','投资决策','学术讲座','其他']
export const emptyMeeting = ():MeetingFields => ({
  title:'',company:'',industry:'',type:meetingTypes[0],startedAt:new Date().toISOString(),
  location:'',interviewee:'',participants:'',tags:'',background:'',project:'',templateId:'pitch',privateMode:false,
})
export const clock = (ms:number) => {
  const seconds = Math.floor((ms || 0)/1000)
  const part = (value:number) => String(value).padStart(2,'0')
  return `${seconds>=3600?part(Math.floor(seconds/3600))+':':''}${part(Math.floor(seconds/60)%60)}:${part(seconds%60)}`
}
export const localDate = (iso:string, long = false) => {
  const time = new Date(iso)
  if (Number.isNaN(time.getTime())) return ''
  return new Intl.DateTimeFormat('zh-CN',long
    ? {year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}
    : {month:'short',day:'numeric'}).format(time)
}
export const errorText = (error:unknown) => (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': Error:\s*/,'')
export type Seek = (time:number, source?:Source) => void
export type Notify = (message:string, error?:boolean) => void

export function Empty({icon, title,children, action}: {icon?:ReactNode;title:string;children?:ReactNode;action?:ReactNode}) {
  return <div className="empty"><span className="empty-icon">{icon ?? <AudioLines size={23}/>}</span>
    <h3>{title}</h3>{children&&<p>{children}</p>}{action}</div>
}

export function Modal({title,children,onClose,wide = false}: {title:string;children:ReactNode;onClose:()=>void;wide?:boolean}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(()=>{const element=dialog.current;element?.showModal();return()=>element?.close()},[])
  return <dialog ref={dialog} className={wide?'modal wide':'modal'} onCancel={e=>{e.preventDefault();onClose()}}
    onClick={e=>{if(e.target===e.currentTarget)onClose()}}>
    <div className="modal-head"><h2>{title}</h2><button className="icon" aria-label="关闭" onClick={onClose}><X size={19}/></button></div>
    {children}
  </dialog>
}

function highlight() {
  return (tree: any) => {
    const visit = (node:any) => {
      if (!node.children) return
      node.children = node.children.flatMap((child:any)=>{
        if (child.type!=='text') { visit(child); return [child] }
        return child.value.split(/(==[^=\n]+==)/).filter(Boolean).map((value:string)=>value.startsWith('==')
          ? {type:'highlight',data:{hName:'mark'},children:[{type:'text',value:value.slice(2,-2)}]}
          : {type:'text',value})
      })
    }
    visit(tree)
  }
}

export function Markdown({content,evidence={},seek,plainLinks=false,onTask}: {content:string;onTask?:(line:number)=>void;evidence?:CitationMap;seek:Seek;plainLinks?:boolean}) {
  const formatted=content
    .replace(/\[\[seg:([a-z\d-]+)\]\]/gi,(_tag,id)=>{
      const item=evidence[id]
      return item ? `[${clock(item.startMs)}](#cite/${id})` : '〔来源待核实〕'
    })
    .replace(/\[((?:\d{1,3}:)?\d{1,2}:\d{2})\](?!\()/g,(_,label)=>{
      const ms=label.split(':').reduce((total:number,value:string)=>total*60+Number(value),0)*1000
      return `[${label}](#time/${ms})`
    })
  return <div className="markdown"><ReactMarkdown remarkPlugins={[remarkGfm,highlight]} urlTransform={url=>url.startsWith('#')?url:''}
    components={{
      li:({node,children,...props})=><li {...props} data-task-line={onTask?node?.position?.start.line:undefined}>{children}</li>,
      input:({checked})=><input type="checkbox" aria-label="完成待办" disabled={!onTask} checked={!!checked}
        onChange={e=>{
          const line=Number(e.currentTarget.closest('li')?.dataset.taskLine)
          if(line>0)onTask?.(line)
        }}/>,
      a:({href,children})=>{
      const match=href?.match(/^#(cite|time)\/([a-z\d-]+)$/)
      if(plainLinks||!match)return <span>{children}</span>
      const item=match[1]==='cite'?evidence[match[2]]:undefined
      const ms=item?.startMs ?? Number(match[2])
      return <button type="button" className="timestamp" onClick={()=>seek(ms,item?.source)}
        title={item?sourceName[item.source]+' · '+(item.corrected??item.raw):'回听录音'}>{children}</button>
    }}}>{formatted}</ReactMarkdown></div>
}

export function ResizeHandle({width,onResize,min,max,side,label}:{width:number;onResize:(value:number)=>void;min:number;max:number;side:'left'|'right'|'top';label?:string}) {
  const axis=useRef<{x:number;w:number}|null>(null)
  const vertical=side==='top'
  const coordinate=(event:{clientX:number;clientY:number})=>vertical?event.clientY:event.clientX
  const current=(handle:HTMLElement)=>{
    const panel=side==='right'?handle.nextElementSibling:handle.previousElementSibling
    const bounds=panel?.getBoundingClientRect()
    return Math.round((vertical?bounds?.height:bounds?.width)??width)
  }
  return <button className={'resize-handle'+(vertical?' horizontal':'')} role="separator" aria-label={label??'调整分栏宽度'} aria-orientation={vertical?'horizontal':'vertical'}
    aria-valuemin={min} aria-valuemax={max} aria-valuenow={width}
    onPointerDown={e=>{axis.current={x:coordinate(e),w:current(e.currentTarget)};e.currentTarget.setPointerCapture(e.pointerId)}}
    onPointerMove={e=>{if(axis.current)onResize(Math.min(max,Math.max(min,axis.current.w+(coordinate(e)-axis.current.x)*(side==='right'?-1:1))))}}
    onPointerUp={()=>{axis.current=null}} onLostPointerCapture={()=>{axis.current=null}}
    onKeyDown={e=>{
      const [less,more]=vertical?['ArrowUp','ArrowDown']:['ArrowLeft','ArrowRight']
      if(e.key!==less&&e.key!==more)return
      e.preventDefault();onResize(Math.min(max,Math.max(min,current(e.currentTarget)+(e.key===less?-12:12)*(side==='right'?-1:1))))
    }}/>
}
