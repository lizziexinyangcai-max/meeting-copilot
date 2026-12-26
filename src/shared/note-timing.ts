import {Plugin} from '@tiptap/pm/state'
import {isHistoryTransaction} from '@tiptap/pm/history'
import type {Node as DocNode} from '@tiptap/pm/model'

// Keep external capture clocks out of editor state until a paragraph gains content.
export function noteTiming(clock:()=>number|null){
  return new Plugin({
    appendTransaction(changes,old,state){
      const ms=clock()
      if(ms===null||!changes.some(t=>t.docChanged)||changes.some(t=>isHistoryTransaction(t)||t.getMeta('loadingNote')))return
      const existing=new Set<DocNode>()
      old.doc.descendants(node=>{if(node.isTextblock||node.type.name==='notePicture')existing.add(node)})
      const tr=state.tr
      state.doc.descendants((node,pos)=>{
        if(existing.has(node)||node.attrs.audioMs!=null)return
        if(node.isTextblock){
          if(!node.textContent.trim()||old.doc.nodeAt(Math.min(pos,old.doc.content.size))?.textContent===node.textContent)return
        }else if(node.type.name!=='notePicture')return
        tr.setNodeAttribute(pos,'audioMs',Math.floor(ms))
      })
      return tr.docChanged?tr:null
    }
  })
}
