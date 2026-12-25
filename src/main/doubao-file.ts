import { wavHeader } from './audio.ts'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { doubao, doubaoFile, doubaoStandard } from '../shared/provider-presets.ts'
import type { ModelDestination } from '../shared/types.ts'
import type { AsrProvider, ASROptions, ProviderConfig, Recognition } from './providers.ts'

export function savedAudioProvider(config:ProviderConfig, target?:{destination:ModelDestination;file?:boolean}) {
  if(!target)return
  const standard=target.destination?.model===doubaoStandard.model
  const expected=target.file===true?(standard?doubaoStandard:doubaoFile):config
  if(target.destination?.baseUrl!==expected.baseUrl||target.destination?.model!==expected.model)
    throw Error('转写服务已变化，请重新确认发送目标。')
  if(target.file===true)return new DoubaoFileAsr(config,standard)
}

class FileRequestError extends Error {
  constructor(readonly code:string|null,message:string){super(message)}
}

function serviceError(status:number,code:string|null,resource:string) {
  const hint=status===401||status===403||code==='45000010'
    ?'豆包拒绝了本次请求。录音已保留，无需重复导入。请在设置里测试文件密钥，确认它有权使用所选服务（'+resource+'）。'
    :status===429?'豆包限流或额度不足，请稍后重试。'
    :status===413?'音频超过服务大小限制。'
    :code==='45000002'?'豆包未收到有效音频。':'豆包文件识别未成功。'
  return new FileRequestError(code,hint+'（HTTP '+status+(code&&/^\d+$/.test(code)?' / '+code:'')+'）可切换到流式补转。')
}

export function fileResults(body:unknown):Recognition[] {
  const invalid=()=>Error('豆包文件识别结果不完整，请重试。')
  if(!body||typeof body!=='object'||!('result' in body))throw invalid()
  const result=body.result
  if(!result||typeof result!=='object')throw invalid()
  const items='utterances' in result?result.utterances:undefined
  if(items!==undefined&&!Array.isArray(items))throw invalid()
  if(items?.length)return items.map((item:unknown)=>{
    if(!item||typeof item!=='object'||!('text' in item)||typeof item.text!=='string'||!item.text.trim()||
       !('start_time' in item)||typeof item.start_time!=='number'||!Number.isFinite(item.start_time)||item.start_time<0||
       !('end_time' in item)||typeof item.end_time!=='number'||!Number.isFinite(item.end_time)||item.end_time<item.start_time)throw invalid()
    const extra='additions' in item?item.additions:null
    const nested=extra&&typeof extra==='object'?('speaker' in extra?extra.speaker:'speaker_id' in extra?extra.speaker_id:null):null
    const id=nested??('speaker_id' in item?item.speaker_id:'speaker' in item?item.speaker:null)
    return {text:item.text.trim(),start:item.start_time/1000,end:item.end_time/1000,
      ...((typeof id==='number'||typeof id==='string')&&/^[a-z0-9_-]{1,24}$/i.test(String(id))?{speakerId:String(id)}:{})}
  })
  if('text' in result&&typeof result.text==='string')return result.text.trim()?[{text:result.text.trim()}]:[]
  throw invalid()
}

export class DoubaoFileAsr implements AsrProvider {
  readonly batchSeconds=300
  readonly stopOnError=true
  constructor(private config:ProviderConfig,private standard=true){
    if(config.baseUrl!==doubao.baseUrl||!config.key)throw Error('请先配置官方豆包转写 API Key。')
  }
  private async post(id:string,body:string,signal:AbortSignal,query=false):Promise<Response|'processing'|'silence'>{
    const target=this.standard?doubaoStandard:doubaoFile
    const url=query?'https://openspeech.bytedance.com/api/v3/auc/bigmodel/query':target.baseUrl
    const timeout=AbortSignal.timeout(query?30000:180000)
    let response:Response
    try{
      response=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.any([timeout,signal]),body,
        headers:{'Content-Type':'application/json','X-Api-Key':this.config.key,'X-Api-Resource-Id':target.model,
          'X-Api-Request-Id':id,'X-Api-Sequence':'-1'}})
    }catch{
      signal.throwIfAborted()
      throw Error(timeout.aborted?'豆包文件转写超时，未自动重发。':'无法连接豆包文件识别服务，请检查网络。')
    }
    const code=response.headers.get('X-Api-Status-Code')
    if(response.ok&&code==='20000000')return response
    await response.body?.cancel()
    if(response.ok&&code==='20000003')return 'silence'
    if(query&&response.ok&&(code==='20000001'||code==='20000002'))return 'processing'
    throw serviceError(response.status,code,target.model)
  }
  async checkFileAccess(){
    const tone=Buffer.alloc(32000)
    for(let i=0;i<16000;i++)tone.writeInt16LE(Math.round(2500*Math.sin(2*Math.PI*440*i/16000)),2*i)
    await this.transcribeFile(Buffer.concat([wavHeader(tone.length),tone]),{words:[],signal:AbortSignal.timeout(60000)})
  }
  async transcribeFile(wav:Uint8Array,options:ASROptions):Promise<Recognition[]>{
    const {signal,task}=options
    signal.throwIfAborted()
    if(wav.length<=44||wav.length>99_000_000)throw Error('录音分段大小不符合豆包文件识别要求。')
    const existing=this.standard?task?.id:undefined
    const id=existing||randomUUID()
    if(!existing){
      const hotwords=[...new Set(options.words.map(w=>w.trim()).filter(Boolean))].slice(0,200).map(word=>({word}))
      const body=JSON.stringify({
        user:{uid:id},audio:{format:'wav',data:Buffer.from(wav.buffer,wav.byteOffset,wav.byteLength).toString('base64')},
        request:{model_name:'bigmodel',show_utterances:true,enable_speaker_info:true,enable_itn:true,enable_punc:true,
          ...(hotwords.length?{corpus:{context:JSON.stringify({hotwords})}}:{})},
      })
      const submitted=await this.post(id,body,signal)
      if(submitted==='silence')return []
      if(submitted==='processing')throw Error('豆包文件识别暂未完成。')
      if(!this.standard)return this.readResult(submitted)
      task?.save(id)
      await submitted.body?.cancel()
    }
    const until=Date.now()+3*3600000
    let interval=existing?0:1000
    while(Date.now()<until){
      if(interval)await delay(interval,undefined,{signal})
      try{
        const response=await this.post(id,'{}',signal,true)
        if(response==='silence')return []
        if(response!=='processing')return this.readResult(response)
      }catch(error){
        // Keep the accepted ID across network errors. Only terminal failures permit resubmission.
        if(error instanceof FileRequestError&&['55001010','55001011','45000001'].includes(error.code??''))task?.save()
        throw error
      }
      interval=Math.min(Math.max(1000,interval*1.5),15000)
    }
    throw Error('豆包文件任务仍在处理中，请稍后再查。')
  }
  private async readResult(response:Response){
    const data:unknown=await response.json().catch(()=>{throw Error('未读到完整的豆包文件转写结果。')})
    return fileResults(data)
  }
}
