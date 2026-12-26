import {Extension, type Editor, type JSONContent} from '@tiptap/core'
import {Plugin, Selection} from '@tiptap/pm/state'
import {Decoration,DecorationSet} from '@tiptap/pm/view'
import {closeHistory} from '@tiptap/pm/history'
import {noteTiming} from '../shared/note-timing'
import {noteSections} from '../shared/transcript'
import {clock} from './base'

const stamp=/\[((?:\d{1,3}:)?[0-5]\d:[0-5]\d)\]/g
const millis=(label:string)=>label.split(':').reduce((t,n)=>t*60+Number(n),0)*1000

// The editable document stores millisecond precision. Markdown uses the same
// human-readable links as earlier versions, including in exported plain notes.
export function noteMarkdown(editor:Editor,tree:JSONContent){
  function withTime(node:JSONContent):JSONContent{
    const children=node.content?.map(withTime)??[]
    const ms=node.attrs?.audioMs
    if(Number.isFinite(ms)&&(node.type==='paragraph'||node.type==='heading'))
      children.push({type:'text',text:' ['+clock(ms)+']'})
    return children.length?{...node,content:children}:node
  }
  return editor.markdown!.serialize(withTime(tree)).replace(/\\\[((?:\d{1,3}:)?[0-5]\d:[0-5]\d)\\\]/g,'[$1]')
}
function restoreTime(block:JSONContent){
  if(block.type==='paragraph'||block.type==='heading'){
    const last=block.content?.at(-1)
    const match=last?.text?.match(/ ?\[((?:\d{1,3}:)?[0-5]\d:[0-5]\d)\]$/)
    if(last?.text&&match&&!last.marks?.length){
      block.attrs={...block.attrs,audioMs:millis(match[1])}
      last.text=last.text.slice(0,match.index)
      if(!last.text)block.content!.pop()
    }
  }else block.content?.forEach(restoreTime)
}

export function loadNote(editor:Editor,source:string,layout?:string){
  if(layout){
    const tree=JSON.parse(layout)
    editor.schema.nodeFromJSON(tree).check()
    return tree as JSONContent
  }
  const content:JSONContent[]=[]
  for(const part of noteSections(source)){
    // Parse text separately from local images. Never load user-provided HTML or URLs as media.
    const previous=content.at(-1)
    if(previous?.type==='notePicture'){
      const match=part.text.match(/^ \[((?:\d{1,3}:)?[0-5]\d:[0-5]\d)\]/)
      if(match){previous.attrs!.audioMs=millis(match[1]);part.text=part.text.slice(match[0].length)}
    }
    if(part.text){
      const value=part.text.replace(/<(?=[a-z!/])/gi,'&lt;').replace(/!\[/g,'\\![')
      const parsed=editor.markdown!.parse(value)
      parsed.content?.forEach(restoreTime)
      content.push(...parsed.content??[])
    }
    if(part.image)content.push({type:'notePicture',attrs:{id:part.image,width:part.width??null}})
  }
  return {type:'doc',content:content.length?content:[{type:'paragraph'}]}
}

export function rearrange(editor:Editor,from:number,target:number){
  const {doc,tr}=editor.state
  if(from<0||from>=doc.childCount||target<0||target>=doc.childCount||from===target)return
  const nodes=doc.content.content.slice()
  const [moving]=nodes.splice(from,1)
  nodes.splice(target,0,moving)
  const start=nodes.slice(0,target).reduce((n,node)=>n+node.nodeSize,0)
  closeHistory(tr).replaceWith(0,doc.content.size,nodes)
  tr.setSelection(Selection.near(tr.doc.resolve(start+1)))
  editor.view.dispatch(tr.scrollIntoView())
  editor.view.focus()
}

export function markTime(editor:Editor,ms:number){
  const {$from}=editor.state.selection
  if(!$from.parent.isTextblock)return
  editor.view.dispatch(editor.state.tr.setNodeAttribute($from.before(),'audioMs',Math.floor(ms)))
}

export function noteBlocks(time:()=>number|null,seek:(ms:number)=>void){
  return Extension.create({
    name:'noteBlocks',
    addGlobalAttributes(){
      return [{types:['paragraph','heading','codeBlock','notePicture'],attributes:{
        audioMs:{default:null,rendered:false,keepOnSplit:false,parseHTML:()=>null}
      }}]
    },
    addKeyboardShortcuts(){
      return {'Mod-Enter':()=>{
        const {$from}=this.editor.state.selection
        for(let depth=$from.depth;depth>0;depth--){
          const item=$from.node(depth)
          if(item.type.name!=='taskItem')continue
          this.editor.view.dispatch(this.editor.state.tr.setNodeAttribute($from.before(depth),'checked',!item.attrs.checked))
          return true
        }
        return false
      }}
    },
    addProseMirrorPlugins(){
      const editor=this.editor
      return [noteTiming(time),new Plugin({
        props:{
          handleClick(_,__,event){
            const time=(event.target as HTMLElement).closest<HTMLElement>('[data-note-ms]')?.dataset.noteMs
            if(!time)return false
            seek(Number(time));return true
          },
          decorations(state){
            const widgets:Decoration[]=[]
            state.doc.forEach((node,pos,index)=>{
              widgets.push(Decoration.widget(pos,()=>{
                const wrap=document.createElement('span')
                wrap.className='note-handle'
                const grip=document.createElement('button')
                grip.type='button';grip.draggable=true;grip.dataset.block=String(index)
                grip.title='拖动调整顺序，或按 ↑ ↓ 移动'
                grip.setAttribute('aria-label','移动第 '+(index+1)+' 块')
                grip.onkeydown=e=>{
                  if(!['ArrowUp','ArrowDown'].includes(e.key))return
                  e.preventDefault()
                  const to=index+(e.key==='ArrowUp'?-1:1)
                  rearrange(editor,index,to)
                  editor.view.dom.querySelector<HTMLButtonElement>('[data-block="'+to+'"]')?.focus()
                }
                wrap.append(grip)
                return wrap
              },{side:-1,key:'grip-'+index,stopEvent:()=>true}))
            })
            state.doc.descendants((node,pos)=>{
              if(node.isText&&node.text){
                for(const match of node.text.matchAll(stamp)){
                  widgets.push(Decoration.inline(pos+match.index,pos+match.index+match[0].length,{
                    class:'timestamp','data-note-ms':String(millis(match[1])),title:'回听录音'
                  }))
                }
              }
              const ms=node.attrs.audioMs
              if(!Number.isFinite(ms)||ms<0||(!node.isTextblock&&node.type.name!=='notePicture'))return
              const at=node.isTextblock?pos+node.nodeSize-1:pos+node.nodeSize
              widgets.push(Decoration.widget(at,()=>{
                const button=document.createElement('button')
                button.type='button';button.textContent=clock(ms)
                button.className='note-anchor'
                button.title='从这里回听'
                button.onmousedown=e=>e.preventDefault()
                button.onclick=()=>seek(ms)
                return button
              },{key:'audio-'+ms+'-'+pos,side:1,stopEvent:()=>true}))
            })
            return DecorationSet.create(state.doc,widgets)
          },
        }
      })]
    }
  })
}

export function dropLocation(editor:Editor,y:number){
  const root=editor.view.dom
  const handles=Array.from(root.querySelectorAll<HTMLElement>('.note-handle'))
  const next=handles.findIndex((el,i)=>{
    const a=el.getBoundingClientRect().top
    const b=handles[i+1]?.getBoundingClientRect().top??el.nextElementSibling?.getBoundingClientRect().bottom??a
    return y<(a+b)/2
  })
  const index=next<0?handles.length:next
  const top=handles[index]?.getBoundingClientRect().top??root.lastElementChild!.getBoundingClientRect().bottom
  return {index,top:top-root.getBoundingClientRect().top}
}
