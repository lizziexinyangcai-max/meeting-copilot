import { randomUUID } from 'node:crypto'
import { gzipSync, gunzipSync } from 'node:zlib'
import { setTimeout as delay } from 'node:timers/promises'
import WebSocket, { type RawData } from 'ws'
import type { AsrProvider, ASROptions, LiveAsrOptions, LiveAsrSession, ProviderConfig, Recognition } from './providers.ts'

const maxPayload = 4 * 1024 * 1024
const packetBytes = 6400 // 200 ms of mono PCM16 at 16 kHz
const maxSocketBuffer=packetBytes*25

export function doubaoPacket(type: 'request'|'audio', data: Buffer, last = false) {
  const compressed = gzipSync(data, {level:1})
  const header = Buffer.from([0x11,type==='request' ? 0x10 : last ? 0x22 : 0x20,type==='request'?0x11:0x01,0,0,0,0,0])
  header.writeUInt32BE(compressed.length,4)
  return Buffer.concat([header,compressed])
}

function asRecord(value: unknown): Record<string,unknown>|undefined {
  return value && typeof value==='object' && !Array.isArray(value) ? value as Record<string,unknown> : undefined
}

export function readDoubaoPacket(frame: Buffer) {
  const invalid = () => Error('豆包返回了无法解析的识别响应。')
  if (frame.length < 8 || frame[0] >> 4 !== 1) throw invalid()
  const type = frame[1] >> 4
  const flags = frame[1] & 15
  const compression = frame[2] & 15
  let offset = (frame[0] & 15)*4
  if (offset < 4 || offset+4 > frame.length) throw invalid()
  if (type === 0xf) {
    const code = frame.readUInt32BE(offset)
    const error = code === 45000081 ? '豆包等待后续音频超时。' : code === 55000031 ? '豆包服务繁忙。' :
      code === 45000002 ? '豆包未收到有效音频。' : '豆包识别失败。'
    throw Error(error+`（${code}）`)
  }
  if (type !== 9 || compression > 1) throw invalid()
  if (flags & 1) offset += 4 // optional sequence
  if (flags & 4) offset += 4 // optional event
  if (offset+4 > frame.length) throw invalid()
  const size = frame.readUInt32BE(offset)
  if (size > maxPayload || offset+4+size !== frame.length) throw invalid()
  if (size === 0) return {last:!!(flags & 2),utterances:[],text:''}
  const bytes = frame.subarray(offset+4)
  let decoded:ReturnType<typeof asRecord>
  try {
    decoded = asRecord(JSON.parse((compression ? gunzipSync(bytes,{maxOutputLength:maxPayload}) : bytes).toString('utf8')))
  } catch { throw invalid() }
  if (!decoded) throw invalid()
  const code = decoded.code
  if (typeof code === 'number' && code !== 0 && code !== 20000000) throw Error(`豆包识别失败（${code}）。`)
  const payload = asRecord(decoded.payload_msg) ?? decoded
  const result = asRecord(payload.result) ?? asRecord(Array.isArray(payload.result) ? payload.result[0] : undefined)
  const utterances = (Array.isArray(result?.utterances) ? result.utterances : []).flatMap((value:unknown)=>{
    const item = asRecord(value)
    if (!item || typeof item.text !== 'string' || !item.text.trim()) return []
    const seconds=(time:unknown)=>typeof time==='number' && Number.isFinite(time) && time>=0 ? time/1000 : undefined
    const extra=asRecord(item.additions)
    const id=extra?.speaker_id ?? extra?.speaker ?? item.speaker_id ?? item.speaker
    const speakerId=(typeof id==='number'||typeof id==='string') && /^[a-z0-9_-]{1,24}$/i.test(String(id)) ? String(id) : undefined
    return [{text:item.text.trim(),start:seconds(item.start_time),end:seconds(item.end_time),definite:item.definite===true,
      ...(speakerId!==undefined ? {speakerId} : {})}]
  })
  return {last:!!(flags & 2) || decoded.is_last_package===true,utterances,text:typeof result?.text==='string' ? result.text : ''}
}

function requestData(words: string[], requestId: string) {
  const hotwords = [...new Set(words.map(word=>word.trim()).filter(Boolean))].slice(0,200).map(word=>({word}))
  return Buffer.from(JSON.stringify({
    user:{uid:requestId},
    audio:{format:'pcm',codec:'raw',rate:16000,bits:16,channel:1},
    request:{
      model_name:'bigmodel',show_utterances:true,result_type:'single',
      enable_nonstream:true,enable_speaker_info:true,ssd_version:"200",enable_punc:true,enable_itn:true,enable_ddc:false,
      ...(hotwords.length ? {corpus:{context:JSON.stringify({hotwords})}} : {}),
    },
  }))
}

function errorForStatus(status: number) {
  if (status===401 || status===403) return Error('豆包 API Key 或资源权限无效，请核对火山引擎语音控制台。')
  if (status===429) return Error('豆包限流或额度用尽，请稍后重试。')
  return Error(`豆包 WebSocket 握手失败（HTTP ${status}）。`)
}

function toBuffer(data:RawData) {
  if (Buffer.isBuffer(data)) return data
  if (Array.isArray(data)) return Buffer.concat(data)
  return Buffer.from(data)
}

function connectDoubao(config:ProviderConfig,requestId:string) {
  return new WebSocket(config.baseUrl,{
    headers:{'X-Api-Key':config.key,'X-Api-Resource-Id':config.model,
      'X-Api-Request-Id':requestId,'X-Api-Connect-Id':requestId},
    handshakeTimeout:4000,maxPayload,followRedirects:false,perMessageDeflate:false,
  })
}

export class DoubaoAsr implements AsrProvider {
  readonly batchSeconds = 20
  constructor(private config:ProviderConfig) {}

  async checkConnection() {
    await new Promise<void>((resolve,reject)=>{
      const ws=connectDoubao(this.config,randomUUID())
      ws.on('error',()=>reject(Error('无法连接豆包实时转写服务。')))
      ws.once('unexpected-response',(_request,response)=>{
        response.resume()
        reject(errorForStatus(response.statusCode ?? 0))
        ws.terminate()
      })
      ws.once('open',()=>{resolve();ws.close()})
      ws.once('close',()=>reject(Error('豆包握手未完成。')))
    })
  }

  openLive(options:LiveAsrOptions): LiveAsrSession {
    return this.openSession(options)
  }

  private openSession(options:LiveAsrOptions) {
    const requestId=randomUUID()
    const ws = connectDoubao(this.config,requestId)
    const queue:Buffer[]=[]
    const finalKeys=new Set<string>()
    let holding:Buffer|undefined
    let sent=0, closing=false, ended=false
    let timeout:ReturnType<typeof setTimeout>|undefined
    let resolve!:()=>void, reject!:(error:Error)=>void
    const done = new Promise<void>((ok,fail)=>{resolve=ok;reject=fail})
    const finish=(error?:Error)=>{
      if(ended)return
      ended=true
      clearTimeout(timeout)
      options.signal.removeEventListener('abort',abort)
      queue.length=0
      holding=undefined
      if(error){ws.terminate();reject(error)}
      else {ws.close();resolve()}
    }
    const abort=()=>finish(Error('豆包会话已取消。'))
    const flush=()=>{
      if(ended || !queue.length || ws.readyState!==WebSocket.OPEN)return
      if (ws.bufferedAmount > maxSocketBuffer) {finish(Error('豆包连接积压，待补转已保存音频。'));return}
      for(const packet of queue.splice(0)){
        ws.send(packet,err=>{if(err)finish(Error('豆包音频发送失败。'))})
      }
    }
    const endAudio=()=>{
      if(!holding){finish();return}
      queue.push(doubaoPacket('audio',holding,true))
      holding=undefined
      flush()
    }
    ws.on('open',()=>{
      if(ended)return
      ws.send(doubaoPacket('request',requestData(options.words,requestId)),err=>{if(err)finish(Error('豆包会话初始化失败。'))})
      if(closing)endAudio()
      else flush()
    })
    ws.on('unexpected-response',(_request,response)=>{
      response.resume()
      finish(errorForStatus(response.statusCode ?? 0))
    })
    ws.on('error',()=>finish(Error('无法连接豆包实时转写服务。')))
    ws.on('close',()=>finish(Error('豆包连接中断，已保存录音可以补转。')))
    ws.on('message',data=>{
      if(ended)return
      try{
        const frame=readDoubaoPacket(toBuffer(data))
        for(const item of frame.utterances){
          if(!item.definite && !frame.last)continue
          const key=item.start===undefined?item.text:String(item.start)
          if(finalKeys.has(key))continue
          finalKeys.add(key)
          options.onFinal({text:item.text,start:item.start,end:item.end,speakerId:item.speakerId})
        }
        const partial=frame.utterances.filter(item=>!item.definite).map(item=>item.text).join(' ')
        if(frame.utterances.length || frame.text)options.onPartial?.(partial || (frame.utterances.length ? '' : frame.text))
        if(frame.last){
          if(!closing) { finish(Error('豆包会话提前结束，剩余音频将补转。'));return }
          if(!frame.utterances.length && !finalKeys.size && frame.text.trim()) {
            options.onFinal({text:frame.text.trim(),start:0,end:sent/32000})
          }
          finish()
        }
      }catch(error){finish(error instanceof Error ? error : Error('豆包识别响应失败。'))}
    })
    if(options.signal.aborted)abort()
    else options.signal.addEventListener('abort',abort,{once:true})

    return {
      done,
      async waitForCapacity(){
        const limit=Date.now()+12000
        while(!ended&&(ws.readyState!==WebSocket.OPEN||ws.bufferedAmount>packetBytes*2)){
          if(Date.now()>=limit)throw Error('豆包连接发送超时，已保存录音可继续补转。')
          await delay(50,undefined,{signal:options.signal})
        }
      },
      send(pcm:Buffer){
        if(ended || closing || !pcm.length)return
        // Keep one 200 ms packet to carry the documented end-of-audio flag.
        if(holding)queue.push(doubaoPacket('audio',holding))
        holding=pcm
        sent+=pcm.length
        if(queue.length>25){finish(Error('豆包连接等待超时。'));return}
        flush()
      },
      stop(){
        if(ended || closing)return done
        closing=true
        if(!sent)finish()
        else {
          if(ws.readyState===WebSocket.OPEN)endAudio()
          timeout=setTimeout(()=>finish(Error('等待豆包返回转写定稿超时。')),10000)
        }
        return done
      },
    }
  }

  async transcribeFile(wav: Uint8Array, options:ASROptions):Promise<Recognition[]> {
    const results:Recognition[]=[]
    const cleanup=new AbortController()
    const signal=AbortSignal.any([options.signal,cleanup.signal])
    const session=this.openSession({...options,signal,onFinal:item=>results.push(item)})
    const pcm=Buffer.from(wav.subarray(44))
    // Pace saved audio using the same authorized streaming endpoint.
    const replay=(async()=>{
      for(let offset=0;offset<pcm.length;offset+=packetBytes){
        if(signal.aborted)throw Error('豆包会话已取消。')
        await session.waitForCapacity()
        session.send(pcm.subarray(offset,offset+packetBytes))
        if(offset+packetBytes<pcm.length)await delay(200,undefined,{signal})
      }
      await session.waitForCapacity()
      await session.stop()
    })()
    try { await Promise.race([replay,session.done]); return results }
    finally { cleanup.abort();void session.stop().catch(()=>{}) }
  }
}
