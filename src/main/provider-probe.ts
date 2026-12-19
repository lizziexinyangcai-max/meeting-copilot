import type { Probe } from '../shared/provider-catalog.ts'
import { doubao } from '../shared/provider-presets.ts'
import { CompatibleLlm, CompatibleAsr, validateBaseUrl, validateAsrEndpoint } from './providers.ts'
import { cleanKey, providerKey, type ProviderKeys } from './provider-keys.ts'
import { DoubaoAsr } from './doubao.ts'
import { DoubaoFileAsr } from './doubao-file.ts'
import { RATE, wavHeader } from './audio.ts'

// A test uses just the selected draft. Never persist it or submit meeting data.
export async function probeProvider(draft:Probe,keys:ProviderKeys){
  if(!draft||!['llm','asr','asr-file'].includes(draft.kind))throw Error('无效的服务类型。')
  const kind=draft.kind==='llm'?'llm':'asr'
  const model=draft.model.trim()
  if(!model)throw Error('请先填写模型 ID。')
  const baseUrl=kind==='llm'?validateBaseUrl(draft.baseUrl):validateAsrEndpoint(draft.baseUrl,model)
  const keyFor=()=>draft.key===undefined?providerKey(keys,kind,baseUrl):cleanKey(draft.key)
  const file=draft.kind==='asr-file'
  if(file&&baseUrl!==doubao.baseUrl)throw Error('文件服务只支持豆包语音。')
  const fileKey=file?(draft.fileKey===undefined?(keys.asrFile?providerKey(keys,'asr',baseUrl,true):''):cleanKey(draft.fileKey)):''
  const key=fileKey||keyFor()
  if(!key&&!['localhost','127.0.0.1','[::1]'].includes(new URL(baseUrl).hostname))throw Error('请填写该服务的 API Key。')
  const config={baseUrl,model,key}
  if(file)return new DoubaoFileAsr(config).checkFileAccess()
  if(kind==='llm'){
    await new CompatibleLlm(config).complete([{role:'user',content:'这是 API 连通测试。请只回复 OK。'}],
      {signal:AbortSignal.timeout(45000),fast:true})
  }else if(baseUrl===doubao.baseUrl){
    await new DoubaoAsr(config).checkConnection()
  }else{
    const pcm=Buffer.alloc(RATE*2)
    for(let i=0;i<RATE;i++)pcm.writeInt16LE(Math.round(2200*Math.sin(i*2*Math.PI*440/RATE)),2*i)
    await new CompatibleAsr(config).transcribeFile(Buffer.concat([wavHeader(pcm.length),pcm]),{words:[],signal:AbortSignal.timeout(45000)})
  }
}
