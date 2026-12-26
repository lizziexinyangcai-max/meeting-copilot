// Edits use textarea offsets within one text block. Never select across image references.
export interface NoteEdit {from:number;to:number;insert:string;start:number;end:number}
export type LineAction='bullet'|'ordered'|'todo'|'quote'|'heading'|'indent'|'outdent'|'check'|'enter'|'backspace'
const list=/^([ \t]*)([-+*]|\d{1,9}[.)])[ \t]+(?:\[([ xX])\][ \t]+)?/
const prefix=/^([ \t]*)(?:([-+*]|\d{1,9}[.)])[ \t]+(?:\[([ xX])\][ \t]+)?|(?:#{1,6}|>)[ \t]+)/
function replace(from:number,to:number,insert:string,start=from+insert.length,end=start):NoteEdit{
  return {from,to,insert,start,end}
}
export function inlineNote(text:string,start:number,end:number,mark:string){
  const selected=text.slice(start,end)
  if(start>=mark.length && text.slice(start-mark.length,start)===mark && text.startsWith(mark,end))
    return replace(start-mark.length,end+mark.length,selected,start-mark.length,end-mark.length)
  return replace(start,end,mark+selected+mark,start+mark.length,end+mark.length)
}

export function editNoteLines(text:string,start:number,end:number,action:LineAction):NoteEdit|undefined{
  const from=start?text.lastIndexOf('\n',start-1)+1:0
  const last=text.indexOf('\n',end>start?end-1:end)
  const to=last<0?text.length:last
  const rows=text.slice(from,to).split('\n')
  const item=list.exec(rows[0])
  const keyboard=['indent','outdent','check','enter','backspace'].includes(action)
  if(keyboard){
    if(!rows.some(row=>list.test(row)))return
    // Keep literal examples in Markdown fences untouched.
    if((text.slice(0,from).match(/^ {0,3}(?:`{3,}|~{3,})/gm)?.length??0)%2)return
  }
  if(action==='enter'||action==='backspace'){
    if(!item||start!==end||start<from+item[0].length)return
    const [full,indent,marker,checked]=item
    const body=rows[0].slice(full.length)
    if(action==='backspace'&&start!==from+full.length)return
    if(action==='backspace'||!body.trim()){
      if(!indent)return replace(from,from+full.length+(body.trim()?0:body.length),'')
      action='outdent'
    }else{
      const next=marker.replace(/^\d+/,n=>String(Number(n)+1))
      return replace(start,end,'\n'+indent+next+' '+(checked===undefined?'':'[ ] '))
    }
  }
  const lines=rows.map(row=>{
    const match=prefix.exec(row)
    const indent=match?.[1]??row.match(/^[ \t]*/)![0]
    const lead=match?.[0]??indent
    const kind=match?.[3]!==undefined?'todo':match?.[2]?(/^[0-9]/.test(match[2])?'ordered':'bullet'):
      match?(lead.trimStart().startsWith('>')?'quote':'heading'):''
    return {row,indent,lead,kind}
  })
  const toggle=lines.every(({kind,row})=>kind===action||(!row.trim()&&rows.length>1))
  const marker=item?.[2]??''
  const step=/^\d/.test(marker)?marker.length+1:2
  // A fresh numbered sublist begins at one. Returning to a parent resumes its sequence.
  let parentNumber=0
  if(action==='outdent'&&item?.[1]&&/^\d/.test(marker)){
    for(const prior of text.slice(0,from).trimEnd().split('\n').reverse()){
      const previous=list.exec(prior)
      if(!previous)break
      if(previous[1].length>=item[1].length)continue
      parentNumber=parseInt(previous[2],10)||0
      break
    }
  }
  const numbers=new Map<number,number>()
  let cursor=start
  const result=lines.map(({row,indent,lead,kind},i)=>{
    if(!row.trim()&&rows.length>1)return row
    let next=lead
    if(action==='indent')next=' '.repeat(step)+lead
    else if(action==='outdent')next=lead.slice(indent.startsWith('\t')?1:Math.min(step,indent.length))
    else if(action==='check'){
      if(kind==='todo')next=lead.replace(/\[([ xX])\]/,(_,c)=>c===' '?'[x]':'[ ]')
    }else{
      const depth=indent.length
      for(const level of numbers.keys())if(level>depth)numbers.delete(level)
      const n=(numbers.get(depth)??0)+1
      numbers.set(depth,n)
      const markers={bullet:'- ',ordered:n+'. ',todo:'- [ ] ',quote:'> ',heading:'## '}
      next=indent+(toggle?'':markers[action])
    }
    if(kind==='ordered'&&indent===item?.[1]){
      if(action==='indent')next=next.replace(/\d+/,String(i+1))
      if(action==='outdent'&&parentNumber)next=next.replace(/\d+/,String(parentNumber+i+1))
    }
    if(i===0)cursor=from+next.length+Math.max(0,start-from-lead.length)
    return next+row.slice(lead.length)
  }).join('\n')
  if(result===text.slice(from,to))return
  if(start===end)return replace(from,to,result,cursor)
  return replace(from,to,result,from,from+result.length)
}
