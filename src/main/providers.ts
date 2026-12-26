import { doubao, doubaoConcurrent } from '../shared/provider-presets.ts'

export interface ProviderConfig { baseUrl: string; model: string; key: string; maxTokens?:number; timeoutMs?:number }
export interface Recognition { text: string; start?: number; end?: number; confidence?: number; speakerId?: string }
export interface ASROptions {
  task?:{id?:string;save:(id?:string)=>void}
  words: string[]; signal: AbortSignal; onPartial?: (text: string) => void }
export interface LiveAsrOptions extends ASROptions { onFinal: (segment: Recognition) => void }
export interface LiveAsrSession { send(pcm: Buffer): void; stop(): Promise<void>; done: Promise<void> }
export interface AsrProvider {
  openLive?(options:LiveAsrOptions): LiveAsrSession
  batchSeconds?: number
  stopOnError?: boolean
  transcribeFile(wav: Uint8Array, options: ASROptions): Promise<Recognition[]>
}
export interface LlmMessage { role: 'system' | 'user' | 'assistant'; content: string; image?:string }
export interface LlmOptions { signal: AbortSignal; onDelta?: (delta: string) => void; json?: boolean; fast?:boolean }
export interface LlmProvider {
  complete(messages: LlmMessage[], options: LlmOptions): Promise<string>
}

export function validateBaseUrl(value: string) {
  const url = new URL(value.trim())
  const loopback = ['127.0.0.1','localhost','[::1]'].includes(url.hostname)
  if ((url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) || url.username || url.password || url.search || url.hash) {
    throw Error('服务地址需使用 HTTPS。仅本机地址允许 HTTP，地址中不能包含凭据或查询参数。')
  }
  return url.href.replace(/\/+$/,'')
}

export function validateAsrEndpoint(value:string, model:string) {
  const url = new URL(value.trim())
  if (url.protocol === 'wss:') {
    if (url.href !== doubao.baseUrl) throw Error('豆包实时转写需使用官方 WebSocket 地址。')
    if (model.trim() !== doubao.model && model.trim() !== doubaoConcurrent) throw Error('请填写豆包 2.0 小时版或并发版的资源 ID。')
    return doubao.baseUrl
  }
  return validateBaseUrl(value)
}

export class ProviderError extends Error {
  constructor(readonly code: number, message: string) { super(message) }
}

function responseError(status: number) {
  const descriptions: Record<number,string> = {
    400:'服务拒绝了请求，请核对模型、接口兼容性和内容大小。',
    401:'API Key 验证失败，请检查设置。',
    402:'模型服务余额不足或未开通计费（HTTP 402）。恢复额度后可重试。',
    403:'该 API Key 无法访问此服务或模型。',
    404:'找不到接口或模型，请检查 Base URL 和模型名称。',
    413:'请求大小超过服务限制。',
    429:'服务限流或额度用尽，请稍后重试。',
  }
  return new ProviderError(status, descriptions[status] || `模型服务请求失败（HTTP ${status}）。`)
}

async function request(config: ProviderConfig, path: string, body: BodyInit, signal: AbortSignal, json = false) {
  const base=validateBaseUrl(config.baseUrl)
  const url=base+path
  const auth:Record<string,string>={}
  if(base==='https://api.anthropic.com/v1'&&path==='/messages'){
    auth['x-api-key']=config.key
    auth['anthropic-version']='2023-06-01'
  }else if(base==='https://api.deepgram.com/v1'&&path.startsWith('/listen?')){
    auth.Authorization='Token '+config.key
    auth['Content-Type']='audio/wav'
  }else if(config.key)auth.Authorization='Bearer '+config.key
  for (let attempt=0; attempt<2; attempt++) {
    const timeout = AbortSignal.timeout(config.timeoutMs??(json ? 240000 : 45000))
    try {
      const response = await fetch(url,{
        method:'POST', body, redirect:'error', signal:AbortSignal.any([signal,timeout]),
        headers:{...auth, ...(json ? {'Content-Type':'application/json'} : {})},
      })
      if (response.ok) return response
      await response.body?.cancel()
      if (response.status >= 500 && attempt === 0) {
        await new Promise(resolve=>setTimeout(resolve,650))
        continue
      }
      throw responseError(response.status)
    } catch (error) {
      if (error instanceof ProviderError) throw error
      if (signal.aborted) throw Error('请求已取消。')
      if (timeout.aborted) throw Error('模型请求超时，可重试。')
      if (attempt > 0) throw Error('无法连接模型服务，请检查网络、Base URL 或本地服务状态。')
      await new Promise(resolve=>setTimeout(resolve,400))
    }
  }
  throw Error('模型服务暂不可用。')
}

export async function* sseEvents(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let pending = ''
  try {
    while (true) {
      const {done,value} = await reader.read()
      if (value) pending += decoder.decode(value,{stream:true})
      if (done) pending += decoder.decode()
      const parts = pending.split(/\r?\n\r?\n/)
      pending = parts.pop() ?? ''
      if (done && pending.trim()) parts.push(pending)
      for (const part of parts) {
        const data = part.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n')
        if (!data) continue
        if (data === '[DONE]') return
        try { yield JSON.parse(data) } catch { throw Error('模型返回了无法解析的流式响应。') }
      }
      if (done) return
    }
  } finally { await reader.cancel().catch(()=>{}); reader.releaseLock() }
}

export function parseTranscription(input: unknown): Recognition[] {
  if (!input || typeof input !== 'object') throw Error('转写服务返回了无效数据。')
  const data = input as {text?:unknown;segments?:unknown[]}
  const segments = Array.isArray(data.segments) ? data.segments.flatMap(item=>{
    if (!item || typeof item !== 'object') return []
    const {text,start,end,confidence,no_speech_prob} = item as Record<string,unknown>
    if (typeof text !== 'string' || !text.trim() || (typeof no_speech_prob === 'number' && no_speech_prob > 0.75)) return []
    return [{text:text.trim(),start:typeof start === 'number' && Number.isFinite(start) ? start : undefined,end:typeof end === 'number' && Number.isFinite(end) ? end : undefined,
      confidence:typeof confidence === 'number' && confidence >= 0 && confidence <= 1 ? confidence : undefined}]
  }) : []
  if (segments.length || (Array.isArray(data.segments) && data.segments.length)) return segments
  if (typeof data.text !== 'string') throw Error('转写服务缺少文字结果。')
  return data.text.trim() ? [{text:data.text.trim()}] : []
}

function parsedJson(content:string) {
  const value=content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1')
  try { JSON.parse(value) } catch { throw Error('模型服务未返回有效 JSON。') }
  return value
}

async function claudeMessages(config:ProviderConfig,messages:LlmMessage[],options:LlmOptions){
  const system=messages.filter(m=>m.role==='system').map(m=>m.content)
  if(options.json)system.push('仅返回符合要求的 JSON，不附加说明或代码围栏。')
  const turns=messages.filter(m=>m.role!=='system').map(({role,content,image})=>{
    if(!image)return {role,content}
    const match=/^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(image)
    if(!match)throw Error('截图格式不支持。')
    return {role,content:[{type:'image',source:{type:'base64',media_type:match[1],data:match[2]}},{type:'text',text:content}]}
  })
  const response=await request(config,'/messages',JSON.stringify({model:config.model,system:system.join('\n\n')||undefined,
    messages:turns,stream:!!options.onDelta,max_tokens:config.maxTokens??(options.fast?4096:16384)}),options.signal,true)
  let text='',stop=''
  if(response.headers.get('content-type')?.includes('text/event-stream')){
    if(!response.body)throw Error('模型服务返回了空响应。')
    let complete=false
    for await(const event of sseEvents(response.body)){
      if(event.type==='error'||event.error)throw Error('Claude 输出中断，请重试。')
      if(event.type==='content_block_delta'&&event.delta?.type==='text_delta'&&typeof event.delta.text==='string'){
        text+=event.delta.text
        options.onDelta?.(event.delta.text)
      }
      if(event.type==='message_delta')stop=event.delta?.stop_reason
      if(event.type==='message_stop')complete=true
    }
    if(!complete)throw Error('Claude 输出未正常完成。')
  }else{
    const data=await response.json()
    stop=data.stop_reason
    if(Array.isArray(data.content))for(const block of data.content)if(block.type==='text'&&typeof block.text==='string')text+=block.text
  }
  if(stop==='max_tokens')throw Error('模型输出达到长度上限，请提高最大输出设置。')
  if(!['end_turn','stop_sequence'].includes(stop)||!text.trim())throw Error('Claude 未返回完整文字。')
  return options.json?parsedJson(text):text.trim()
}

export class CompatibleAsr implements AsrProvider {
  constructor(private config: ProviderConfig) {}
  get batchSeconds(){
    return ['https://api.groq.com/openai/v1','https://api.mistral.ai/v1','https://api.siliconflow.cn/v1','https://api.deepgram.com/v1'].includes(validateBaseUrl(this.config.baseUrl))?12:undefined
  }
  async transcribeFile(wav: Uint8Array, options: ASROptions): Promise<Recognition[]> {
    const model = this.config.model
    const base=validateBaseUrl(this.config.baseUrl)
    if(base==='https://api.deepgram.com/v1'){
      const params=new URLSearchParams({model,language:'multi',smart_format:'true',utterances:'true'})
      const response=await request(this.config,'/listen?'+params,Uint8Array.from(wav),options.signal)
      const {results}=await response.json()
      const rows=results?.utterances
      const segments=Array.isArray(rows)?rows.map(r=>({text:r?.transcript,start:r?.start,end:r?.end,confidence:r?.confidence})):undefined
      return parseTranscription({text:results?.channels?.[0]?.alternatives?.[0]?.transcript,segments})
    }
    const part = new FormData()
    part.append('file',new Blob([Uint8Array.from(wav)],{type:'audio/wav'}),'audio.wav')
    part.append('model',model)
    const timestamped = model === 'whisper-1'||(base==='https://api.groq.com/openai/v1'&&model.startsWith('whisper-large-'))
    const streaming = !!options.onPartial && /^(gpt-transcribe|gpt-4o-(mini-)?transcribe)$/.test(model)
    if(base==='https://api.mistral.ai/v1'){
      part.append('timestamp_granularities','segment')
    }else if(base!=='https://api.siliconflow.cn/v1'){
      part.append('response_format',timestamped ? 'verbose_json' : 'json')
      if (timestamped) part.append('timestamp_granularities[]','segment')
      if (streaming) part.append('stream','true')
      if (options.words.length) part.append('prompt', options.words.join('、').slice(0,350))
    }
    const response = await request(this.config,'/audio/transcriptions',part,options.signal)
    if (!response.headers.get('content-type')?.includes('text/event-stream')) return parseTranscription(await response.json())
    if (!response.body) throw Error('转写服务返回了空响应。')
    let text = '', final: Recognition[] | null = null
    for await (const item of sseEvents(response.body)) {
      if (item.type === 'error' || item.error) throw Error('转写流中断，可使用本地录音重试。')
      if (item.type === 'transcript.text.delta' && typeof item.delta === 'string') {
        text += item.delta
        options.onPartial?.(text)
      }
      if (item.type === 'transcript.text.done') final = parseTranscription(item)
    }
    if (final === null) throw Error('转写服务未返回确认结果，可以重试。')
    return final
  }
}

export class CompatibleLlm implements LlmProvider {
  constructor(private config: ProviderConfig) {}
  async complete(messages: LlmMessage[], options: LlmOptions): Promise<string> {
    const base=validateBaseUrl(this.config.baseUrl)
    if(base==='https://api.anthropic.com/v1')return claudeMessages(this.config,messages,options)
    const host=new URL(base).hostname
    const promptJson=options.json&&['api.minimax.cn','tokenhub.tencentmaas.com','qianfan.baidubce.com','openrouter.ai','api.siliconflow.cn','api.grok.com'].includes(host)
    if(promptJson)messages=[{role:'system',content:'只返回要求的合法 JSON，不要代码围栏或额外说明。'},...messages]
    const gpt5=host==='api.openai.com'&&this.config.model.startsWith('gpt-5')
    const response = await request(this.config,'/chat/completions',JSON.stringify({
      model:this.config.model,messages:messages.map(({role,content,image})=>({role,content:image?[{type:'text',text:content},{type:'image_url',image_url:{url:image}}]:content})),stream:!!options.onDelta,
      ...(this.config.maxTokens?{[gpt5?'max_completion_tokens':'max_tokens']:this.config.maxTokens}:{}),
      ...(host==='dashscope.aliyuncs.com'&&/^qwen-(plus|flash)$/.test(this.config.model)?{enable_thinking:false}:{}),
      ...(host==='api.moonshot.cn'&&this.config.model.startsWith('kimi-k3.1-pro')&&options.fast?{reasoning_effort:'low'}:{}),
      ...(options.fast && new URL(this.config.baseUrl).hostname==='api.deepseek.com' ? {thinking:{type:'disabled'}} : {}),
      ...(options.fast&&['open.bigmodel.cn','ark.cn-beijing.volces.com'].includes(host)?{thinking:{type:'disabled'}}:{}),
      ...(options.json&&!promptJson ? {response_format:{type:'json_object'}} : {}),
    }),options.signal,true)
    let content = ''
    if (response.headers.get('content-type')?.includes('text/event-stream')) {
      if (!response.body) throw Error('模型服务返回了空响应。')
      let finish = false
      for await (const item of sseEvents(response.body)) {
        if (item.error) throw Error('模型输出中断，可重试。')
        const choice = item.choices?.[0]
        const delta = choice?.delta?.content
        if (typeof delta === 'string') { content += delta; options.onDelta?.(delta) }
        if (choice?.finish_reason === 'length') throw Error('模型输出达到长度上限，请选择支持更长输出的模型。')
        if (choice?.finish_reason === 'content_filter') throw Error('模型服务过滤了此次输出。')
        if (choice?.finish_reason) finish = true
      }
      if (!finish) throw Error('模型输出未正常完成，可重试。')
    } else {
      const data = await response.json()
      const choice = data.choices?.[0]
      if (choice?.finish_reason === 'length') throw Error('模型输出达到长度上限，请选择支持更长输出的模型。')
      if (choice?.finish_reason === 'content_filter' || choice?.message?.refusal) throw Error('模型未接受此请求，请检查输入内容。')
      content = typeof choice?.message?.content === 'string' ? choice.message.content : ''
    }
    if (!content.trim()) throw Error('模型服务返回了空结果。')
    if (options.json) return parsedJson(content)
    return content.trim()
  }
}
