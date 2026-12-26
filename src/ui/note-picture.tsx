import {useEffect,useState,useRef} from 'react'
import {Scaling} from 'lucide-react'
import type {Material} from '../shared/types'
import type {Preview} from './materials'
import {go} from './base'

export function NotePicture({item,reference,meeting,width,onOpen,onRemove,onResize}:{
  item?:Material;reference?:string;meeting:string;width?:number;onOpen:(p:Preview)=>void;onRemove?:()=>void;onResize?:(value?:number)=>void
}){
  const [dragWidth,setDragWidth]=useState<number>()
  const drag=useRef<{x:number;initial:number;container:number}|undefined>(undefined)
  const size=dragWidth??width
  const move=(x:number)=>{
    const d=drag.current!
    return Math.max(20,Math.min(100,Math.round(100*(d.initial+x-d.x)/d.container)))
  }
  const [picture,setPicture]=useState<Preview>()
  const [failed,setFailed]=useState(false)
  const imageId=item?.id??reference
  useEffect(()=>{
    let active=true
    setPicture(undefined);setFailed(false)
    if(imageId)void go('materials:open',imageId,meeting).then(value=>{
      if(active&&value.material.meetingId===meeting&&['Notes','会议截图'].includes(value.material.path)&&value.image)setPicture(value)
      else if(active)setFailed(true)
    }).catch(()=>{if(active)setFailed(true)})
    return()=>{active=false}
  },[meeting,imageId,item?.version])
  return <figure className="note-picture">
    {picture?<div className={'note-frame'+(size?' sized':'')} style={{width:size?size+'%':undefined}}>
      <button type="button" className="note-zoom" title="点击放大" onClick={()=>onOpen(picture)}>
        <img draggable={false} loading="lazy" src={picture.image} alt={picture.material.name}/>
      </button>
      {onResize&&<button className="note-grip" type="button" title="拖动缩放，左右键微调，双击恢复原尺寸" aria-label="调整图片宽度"
        onDoubleClick={()=>onResize()}
        onKeyDown={e=>{
          if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return
          e.preventDefault()
          const frame=e.currentTarget.parentElement!
          const current=width??Math.round(frame.offsetWidth/frame.parentElement!.clientWidth*100)
          onResize(current+(e.key==='ArrowLeft'?-5:5))
        }}
        onPointerDown={e=>{
          if(e.button!==0||!e.isPrimary)return
          e.preventDefault()
          const frame=e.currentTarget.parentElement!
          drag.current={x:e.clientX,initial:frame.getBoundingClientRect().width,container:frame.parentElement!.clientWidth}
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={e=>{if(drag.current&&e.isPrimary)setDragWidth(move(e.clientX))}}
        onPointerUp={e=>{
          if(!drag.current||!e.isPrimary)return
          const next=move(e.clientX)
          if(e.clientX!==drag.current.x)onResize(next)
          drag.current=undefined;setDragWidth(undefined)
        }}
        onLostPointerCapture={()=>{drag.current=undefined;setDragWidth(undefined)}}>
        <Scaling size={13}/>
      </button>}
    </div>:<span className="muted">{failed?'图片无法读取':imageId?'正在加载图片…':'图片暂不可用'}</span>}
    {onRemove&&<figcaption className="note-picture-tools">
      {picture&&onResize&&<>
        <select aria-label="图片显示宽度" value={size??''} onChange={e=>onResize(Number(e.target.value)||undefined)}>
          <option value="">原尺寸</option>
          {[...new Set([25,50,75,100,...(size?[size]:[])])].sort((a,b)=>a-b).map(n=><option key={n} value={n}>{n}%</option>)}
        </select>
        <span>拖动右下角缩放</span>
      </>}
      <button type="button" className="note-remove" title="保留会议材料中的原图" onClick={onRemove}>移出笔记</button>
    </figcaption>}
  </figure>
}
