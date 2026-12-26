import {useState} from 'react'
import type {Editor} from '@tiptap/core'
import {TextSelection} from '@tiptap/pm/state'
import type {ModelDestination} from '../shared/types'
import {go,Modal,errorText} from './base'

const actions={polish:'润色文字',outline:'提炼要点',explain:'解释术语'}
type Action=keyof typeof actions
export function NoteAI({editor,id,target,onClose}:{editor:Editor;id:string;target:ModelDestination;onClose:()=>void}){
  const [source]=useState(()=>{
    const {doc,selection:{from,to,$from,$to}}=editor.state
    return {doc,from,to,text:doc.textBetween(from,to,'\n'),target,
      replace:$from.sameParent($to)&&$from.parent.isTextblock,after:$to.after(1)}
  })
  const [action,setAction]=useState<Action>('polish')
  const [busy,setBusy]=useState(false)
  const [answer,setAnswer]=useState('')
  const [error,setError]=useState('')
  const request=async()=>{
    setBusy(true);setError('');setAnswer('')
    try{setAnswer(await go('ai:note',id,source.text,true,source.target,action))}
    catch(e){setError(errorText(e))}
    finally{setBusy(false)}
  }
  const apply=(replace:boolean)=>{
    if(!editor.state.doc.eq(source.doc))return setError('笔记已经变化，请关闭后重新选取文字。')
    const lines=answer.split(/\r?\n/).filter(s=>s.trim())
    const {tr,schema}=editor.state
    if(replace){
      if(!source.replace)return
      tr.insertText(answer,source.from,source.to)
    }else{
      // Insert plain text nodes only. Model output cannot create images, links or timestamps.
      const paragraphs=lines.map(line=>schema.nodes.paragraph.create(null,schema.text(line)))
      const result=action==='outline'?[schema.nodes.bulletList.create(null,lines.map(line=>
        schema.nodes.listItem.create(null,schema.nodes.paragraph.create(null,schema.text(line.replace(/^[-*] +/,'')||line)))) )]:paragraphs
      tr.insert(source.after,result)
      tr.setSelection(TextSelection.near(tr.doc.resolve(source.after+1)))
    }
    editor.view.dispatch(tr.scrollIntoView())
    onClose()
    editor.commands.focus()
  }
  return <Modal title="整理选中文字" onClose={onClose}>
    <div className="form-body note-ai">
      <div className="switch">{(Object.keys(actions) as Action[]).map(key=><button key={key} disabled={busy} className={key===action?'on':''}
        onClick={()=>{setAction(key);setAnswer('');setError('')}}>{actions[key]}</button>)}</div>
      <strong>选中内容 · {source.text.length} 字</strong><pre>{source.text}</pre>
      <small>确认后仅将以上文字和整理要求发送给 {source.target.model}（{source.target.baseUrl}）。不附加其他笔记、图片或逐字稿。</small>
      {answer&&<><strong>建议稿 · 尚未写入笔记</strong><pre>{answer}</pre></>}
      {error&&<p className="form-error">{error}</p>}
    </div>
    <footer className="modal-actions">
      <button className="button" onClick={onClose}>关闭</button>
      <button className={'button'+(answer?'':' primary')} disabled={busy||source.text.length>12000} onClick={request}>
        {busy?'正在整理…':answer?'重新生成':source.text.length>12000?'最多选 12,000 字':'确认发送'}</button>
      {answer&&<>
        {source.replace&&!answer.includes('\n')&&<button className="button" onClick={()=>apply(true)}>替换选区</button>}
        <button className="button primary" onClick={()=>apply(false)}>插入下方</button>
      </>}
    </footer>
  </Modal>
}
