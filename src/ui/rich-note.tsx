import {useEffect,useRef,useState,useImperativeHandle,type ReactNode,type Ref,type KeyboardEvent} from 'react'
import {createRoot} from 'react-dom/client'
import {Editor, Node as TipNode} from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import {TaskList,TaskItem} from '@tiptap/extension-list'
import Highlight from '@tiptap/extension-highlight'
import {TableKit} from '@tiptap/extension-table'
import {Markdown} from '@tiptap/markdown'
import {Bold,Heading2,Highlighter,Italic,List,ListOrdered,ListChecks,Quote,Redo2,Undo2,Clock3,Table2,Sparkles,IndentIncrease,IndentDecrease} from 'lucide-react'
import type {ModelDestination} from '../shared/types'
import {noteImage,noteSections} from '../shared/transcript'
import {clock,errorText, type Seek} from './base'
import type {Preview} from './materials'
import {NotePicture} from './note-picture'
import {NoteAI} from './note-ai'
import {loadNote,markTime,noteMarkdown,noteBlocks,rearrange,dropLocation} from './note-blocks'
import './rich-note.css'

export type RichHandle={image:(id:string)=>void}
type Props={
  ref:Ref<RichHandle>; id:string; source:string; layout?:string; time:number; recording:boolean
  seek:Seek; target?:ModelDestination; privateMode:boolean; attachments:ReactNode
  onOpen:(value:Preview)=>void; onChange:(value:string,layout:string)=>void; onBlur:()=>void
  onError:(reason:string)=>void; paste:(data:DataTransfer)=>boolean
}

function pictureNode(id:string,open:(value:Preview)=>void){
  return TipNode.create({
    name:'notePicture',group:'block',atom:true,selectable:true,
    addAttributes(){return {id:{default:null},width:{default:null}}},
    renderHTML(){return ['span',{'data-picture':''},'[本地图片]']},
    renderMarkdown(node){
      const {id,width,audioMs}=node.attrs!
      return noteImage(id,width??undefined)+(Number.isFinite(audioMs)?' ['+clock(audioMs)+']':'')
    },
    addNodeView(){
      return ({node,view,getPos})=>{
        const dom=document.createElement('div')
        dom.className='rich-picture';dom.contentEditable='false'
        const root=createRoot(dom)
        let current=node
        const draw=()=>{
          const reference=current.attrs.id
          if(typeof reference!=='string'||noteSections(noteImage(reference))[0].image!==reference){
            root.render('无效的图片引用');return
          }
          root.render(<NotePicture meeting={id} reference={reference} width={current.attrs.width??undefined}
            onOpen={open} onResize={width=>{
              const pos=getPos()
              if(pos!==undefined)view.dispatch(view.state.tr.setNodeAttribute(pos,'width',width??null))
            }} onRemove={()=>{
              const pos=getPos()
              if(pos!==undefined)view.dispatch(view.state.tr.delete(pos,pos+current.nodeSize))
            }}/>)
        }
        draw()
        return {dom,stopEvent:()=>true,ignoreMutation:()=>true,
          update(next){if(next.type!==current.type)return false;current=next;draw();return true},
          destroy(){queueMicrotask(()=>root.unmount())}}
      }
    }
  })
}

function Format({editor:e,time,ai,privateMode}:{editor:Editor;time:number;ai?:()=>void;privateMode:boolean}){
  const listItem=e.isActive('taskItem')?'taskItem':'listItem'
  const chain=()=>e.chain().focus()
  const actions=[
    {name:'撤销',Icon:Undo2,run:()=>chain().undo().run(),disabled:!e.can().undo()},
    {name:'重做',Icon:Redo2,run:()=>chain().redo().run(),disabled:!e.can().redo()},
    {name:'标题',Icon:Heading2,run:()=>chain().toggleHeading({level:2}).run(),active:e.isActive('heading')},
    {name:'加粗',Icon:Bold,run:()=>chain().toggleBold().run(),active:e.isActive('bold')},
    {name:'斜体',Icon:Italic,run:()=>chain().toggleItalic().run(),active:e.isActive('italic')},
    {name:'高亮',Icon:Highlighter,run:()=>chain().toggleHighlight().run(),active:e.isActive('highlight')},
    {name:'无序列表',Icon:List,run:()=>chain().toggleBulletList().run(),active:e.isActive('bulletList')},
    {name:'有序列表',Icon:ListOrdered,run:()=>chain().toggleOrderedList().run(),active:e.isActive('orderedList')},
    {name:'待办',Icon:ListChecks,run:()=>chain().toggleTaskList().run(),active:e.isActive('taskList')},
    {name:'减少缩进',Icon:IndentDecrease,run:()=>chain().liftListItem(listItem).run(),disabled:!e.can().liftListItem(listItem)},
    {name:'增加缩进',Icon:IndentIncrease,run:()=>chain().sinkListItem(listItem).run(),disabled:!e.can().sinkListItem(listItem)},
    {name:'引用',Icon:Quote,run:()=>chain().toggleBlockquote().run(),active:e.isActive('blockquote')},
    {name:'插入表格',Icon:Table2,run:()=>chain().insertTable({rows:3,cols:3,withHeaderRow:true}).run(),disabled:e.isActive('table')},
    {name:'标记回听位置',Icon:Clock3,run:()=>markTime(e,time)},
  ]
  const selected=!!e.state.doc.textBetween(e.state.selection.from,e.state.selection.to).trim()
  return <div className="rich-tools">
    <div className="rich-actions" role="group" aria-label="文档格式">
      {actions.map(({name,Icon,active,run,disabled})=><button type="button" className="icon" title={name}
        aria-pressed={active} aria-label={name} key={name} onMouseDown={ev=>ev.preventDefault()} onClick={run} disabled={disabled}><Icon size={16}/></button>)}
      <button type="button" className="rich-ai" title={privateMode?'敏感会议不发送笔记':!ai?'请先配置问答模型':selected?'整理选中文字':'先选中一段文字'}
        disabled={!selected||!ai||privateMode} onMouseDown={ev=>ev.preventDefault()} onClick={ai}><Sparkles size={14}/> AI 整理</button>
    </div>
    {e.isActive('table')&&<div className="rich-table-actions" onMouseDown={ev=>ev.preventDefault()}>
      <button onClick={()=>chain().addRowAfter().run()}>下方加行</button>
      <button onClick={()=>chain().addColumnAfter().run()}>右侧加列</button>
      <button onClick={()=>chain().deleteRow().run()}>删行</button>
      <button onClick={()=>chain().deleteColumn().run()}>删列</button>
      <button onClick={()=>chain().deleteTable().run()}>移除表格</button>
    </div>}
  </div>
}

const quickActions=[
  {title:'标题',Icon:Heading2,run:(e:Editor)=>e.chain().focus().setHeading({level:2}).run()},
  {title:'无序列表',Icon:List,run:(e:Editor)=>e.chain().focus().toggleBulletList().run()},
  {title:'有序列表',Icon:ListOrdered,run:(e:Editor)=>e.chain().focus().toggleOrderedList().run()},
  {title:'待办',Icon:ListChecks,run:(e:Editor)=>e.chain().focus().toggleTaskList().run()},
  {title:'引用',Icon:Quote,run:(e:Editor)=>e.chain().focus().toggleBlockquote().run()},
  {title:'表格',Icon:Table2,run:(e:Editor)=>e.chain().focus().insertTable({rows:3,cols:3,withHeaderRow:true}).run()}
]

export function RichNote(props:Props){
  const mounted=useRef<HTMLDivElement>(null)
  const latest=useRef(props)
  latest.current=props
  const [editor,setEditor]=useState<Editor>()
  const [,refresh]=useState(0)
  const [ai,setAI]=useState(false)
  const [quick,setQuick]=useState<{index:number;top:number;above:boolean}>()
  const choose=(index:number)=>{
    if(editor)quickActions[index].run(editor)
    setQuick(undefined)
  }
  const keyboard=(event:KeyboardEvent<HTMLDivElement>)=>{
    if(!editor||event.nativeEvent.isComposing||event.keyCode===229||event.altKey||event.metaKey||event.ctrlKey)return
    if(!(event.target as HTMLElement).classList.contains('rich-page'))return
    const {$from,empty}=editor.state.selection
    if(quick){
      if(['ArrowUp','ArrowDown','Escape','Enter'].includes(event.key)){
        event.preventDefault();event.stopPropagation()
        if(event.key==='Escape')setQuick(undefined)
        else if(event.key==='Enter')choose(quick.index)
        else setQuick({...quick,index:(quick.index+(event.key==='ArrowUp'?-1:1)+quickActions.length)%quickActions.length})
      }else{
        setQuick(undefined)
        if(event.key.length===1)editor.commands.insertContent('/')
      }
      return
    }
    if((event.key==='/'||event.key==='／')&&empty&&$from.depth===1&&$from.parent.type.name==='paragraph'&&!$from.parent.content.size){
      event.preventDefault();event.stopPropagation()
      const rect=editor.view.coordsAtPos($from.pos)
      const parent=event.currentTarget.getBoundingClientRect()
      const bottom=event.currentTarget.closest('.workspace-scroll')?.getBoundingClientRect().bottom??window.innerHeight
      const above=bottom-rect.bottom<224&&rect.top>240
      setQuick({top:(above?rect.top-5:rect.bottom+5)-parent.top,above,index:0})
    }
  }
  const drag=useRef<number|null>(null)
  const [line,setLine]=useState<number>()
  useEffect(()=>{
    if(!mounted.current)return
    const p=latest.current
    let e:Editor|undefined
    try{
      e=new Editor({
        element:mounted.current,injectCSS:false,enableContentCheck:true,
        extensions:[
          StarterKit.configure({link:{openOnClick:false,autolink:false},trailingNode:{node:'paragraph'}}),
          Highlight,TaskList,TaskItem.configure({nested:true}),TableKit.configure({table:{resizable:true}}),
          Markdown.configure({markedOptions:{gfm:true,breaks:true}}),pictureNode(p.id,p.onOpen),
          noteBlocks(()=>latest.current.recording?latest.current.time:null,ms=>latest.current.seek(ms))
        ],
        editorProps:{
          attributes:{class:'rich-page',role:'textbox','aria-label':'我的笔记文档','aria-multiline':'true',spellcheck:'false'},
          handlePaste:(_,event)=>!!event.clipboardData&&latest.current.paste(event.clipboardData),
          handleDrop:(_,event)=>!!event.dataTransfer?.files.length,
        }
      })
      const doc=loadNote(e,p.source,p.layout)
      e.chain().setMeta('loadingNote',true).setMeta('addToHistory',false).setContent(doc,{emitUpdate:false,errorOnInvalidContent:true}).run()
      e.commands.setTextSelection(1)
      e.on('transaction',()=>refresh(n=>n+1))
      e.on('update',({editor})=>{
        const json=editor.getJSON()
        latest.current.onChange(noteMarkdown(editor,json),JSON.stringify(json))
      })
      e.on('blur',()=>{setQuick(undefined);latest.current.onBlur()})
      setEditor(e)
    }catch(error){
      e?.destroy();p.onError(errorText(error));return
    }
    return ()=>e?.destroy()
  },[props.id])
  useImperativeHandle(props.ref,()=>({image(id){
    editor?.chain().focus().insertContent({type:'notePicture',attrs:{id}}).run()
  }}),[editor])
  const clearDrag=()=>{drag.current=null;setLine(undefined)}
  return <>
    {editor&&!editor.isDestroyed&&<Format editor={editor} time={props.time} privateMode={props.privateMode} ai={props.target?()=>setAI(true):undefined}/>}
    {props.attachments}
    <div className="rich-canvas" onKeyDownCapture={keyboard} onPointerDown={()=>setQuick(undefined)} onDragStartCapture={event=>{
      const button=(event.target as HTMLElement).closest<HTMLElement>('[data-block]')
      if(!button)return
      event.stopPropagation()
      drag.current=Number(button.dataset.block)
      event.dataTransfer.setData('application/x-meeting-block',button.dataset.block!)
      event.dataTransfer.effectAllowed='move'
    }} onDragOverCapture={event=>{
      if(!editor||drag.current===null)return
      event.preventDefault();event.stopPropagation()
      event.dataTransfer.dropEffect='move'
      setLine(dropLocation(editor,event.clientY).top)
    }} onDropCapture={event=>{
      if(!editor||drag.current===null)return
      event.preventDefault();event.stopPropagation()
      const to=dropLocation(editor,event.clientY).index
      rearrange(editor,drag.current,to>drag.current?to-1:to)
      clearDrag()
    }} onDragEndCapture={clearDrag}>
      <div className="rich-mount" ref={mounted}/>
      {quick&&<div className="note-quick" role="listbox" aria-label="快捷插入"
        style={{top:quick.top,transform:quick.above?'translateY(-100%)':undefined}}
        onPointerDown={event=>event.stopPropagation()} onMouseDown={event=>event.preventDefault()}>
        {quickActions.map(({Icon,title},index)=><button type="button" role="option" aria-selected={quick.index===index} key={title}
          onMouseEnter={()=>setQuick({...quick,index})} onClick={()=>choose(index)}><Icon size={15}/>{title}</button>)}
      </div>}
      {line!==undefined&&<div className="rich-drop" style={{top:line}}/>}
    </div>
    {ai&&editor&&props.target&&!props.privateMode&&<NoteAI editor={editor} id={props.id} target={props.target} onClose={()=>setAI(false)}/>}
  </>
}
