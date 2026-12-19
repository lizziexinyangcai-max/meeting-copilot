import { doubao, doubaoStandard } from '../shared/provider-presets.ts'
import { providers } from '../shared/provider-catalog.ts'
import type { SettingsUpdate } from '../shared/types.ts'

export type ProviderKind='asr'|'llm'
type Entry={url:string;key:string}
export type ProviderKeys=Partial<Record<ProviderKind|'asrFile',Entry>>&{otherProviders?:Partial<Record<ProviderKind,Entry[]>>}

export function configuredProviders(keys:ProviderKeys){
  return providers.filter(p=>p.baseUrl&&providerKey(keys,p.kind,p.baseUrl)).map(p=>p.id)
}
export function cleanKey(value:string){
  if(typeof value!=='string'||value.length>4096||/[^!-~]/.test(value.trim()))throw Error('请核对 API Key，不能包含空格、换行或中文字符。')
  return value.trim()
}

export function hasFileKey(keys:ProviderKeys) {
  return keys.asrFile?.url===doubaoStandard.baseUrl && !!keys.asrFile.key
}

export function providerKey(keys:ProviderKeys,kind:ProviderKind,endpoint:string,file=false){
  if(file){
    if(kind!=='asr'||endpoint!==doubao.baseUrl)throw Error('录音文件识别仅适用于官方豆包语音服务。')
    if(keys.asrFile){
      if(!hasFileKey(keys))throw Error('请重新保存豆包录音文件 API Key。')
      return keys.asrFile.key
    }
  }
  return keys[kind]?.url===endpoint?keys[kind].key:keys.otherProviders?.[kind]?.find(entry=>entry.url===endpoint)?.key??''
}

// Patch only the requested credentials. Model profiles and Feishu share this vault.
export function updateProviderKeys(previous:ProviderKeys,input:SettingsUpdate,asrUrl:string,llmUrl:string){
  const next:ProviderKeys={...previous}
  const set=(kind:keyof ProviderKeys,url:string,value?:string)=>{
    if(value===undefined)return
    const key=value.trim()
    if(!key)delete next[kind]
    else next[kind]={url,key}
  }
  // Preserve one credential per service and exact endpoint in the same local vault.
  for(const kind of ['asr','llm'] as const){
    const url=kind==='asr'?asrUrl:llmUrl
    const value=kind==='asr'?input.asrKey:input.llmKey
    const active=previous[kind]
    if(active?.url!==url){
      const saved=previous.otherProviders?.[kind]??[]
      const restore=saved.find(entry=>entry.url===url)
      const others=saved.filter(entry=>entry.url!==url&&entry.url!==active?.url)
      if(active?.key)others.push(active)
      if(others.length||saved.length)next.otherProviders={...next.otherProviders,[kind]:others}
      if(restore)next[kind]=restore
      else delete next[kind]
    }
    if(value!==undefined)set(kind,url,cleanKey(value))
  }
  if(input.asrFileKey!==undefined){
    if(asrUrl!==doubao.baseUrl)throw Error('请选择豆包 2.0 后再修改录音文件密钥。')
    if(/[^!-~]/.test(input.asrFileKey.trim()))throw Error('录音文件 API Key 不能包含空格、换行或中文字符。')
    set('asrFile',doubaoStandard.baseUrl,cleanKey(input.asrFileKey))
  }
  return next
}
