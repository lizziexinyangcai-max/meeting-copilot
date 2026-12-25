import { useState } from 'react'
import type { Settings } from '../shared/types'
import { doubao, doubaoFile, doubaoStandard } from '../shared/provider-presets'

const preference='meeting.saved-asr'
export function useSavedAsr(settings:Settings|null){
  const [chosen,setMethod]=useState(()=>{
    const value=localStorage.getItem(preference)
    if(value==='standard'||value==='file'||value==='stream')return value
    return undefined
  })
  const method=chosen??(settings?.hasAsrFileKey?'standard':'stream')
  const endpoint=settings?.asr
  const isDoubao=endpoint?.baseUrl===doubao.baseUrl
  const file=isDoubao&&method!=='stream'
  const destination=file?(method==='standard'?doubaoStandard:doubaoFile):endpoint
  const target=destination?{destination:{baseUrl:destination.baseUrl,model:destination.model},file}:undefined
  const selector=(onChange:()=>void,disabled=false)=>isDoubao&&<>
    <label className="field">会后转写方式<select aria-label="会后转写方式" value={method} disabled={disabled}
      onChange={e=>{setMethod(e.target.value);localStorage.setItem(preference,e.target.value);onChange()}}>
      <option value="standard">豆包 · 录音文件识别 2.0 标准版</option>
      <option value="file">豆包 · 录音文件极速版</option>
      <option value="stream">豆包 · 流式补转（接近录音原时长）</option>
    </select></label>
    <p className="muted">{file?(settings?.hasAsrFileKey?'使用录音文件密钥':'使用实时转写密钥')+'，分段直传豆包，按 '+destination?.model+' 计费。':'使用实时转写服务，按录音进度发送。'}</p>
  </>
  return {target,selector,isDoubao}
}
