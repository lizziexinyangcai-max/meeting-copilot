import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { defaults } from '../src/main/database.ts'
import { probeProvider } from '../src/main/provider-probe.ts'
import { configuredProviders, providerKey, updateProviderKeys } from '../src/main/provider-keys.ts'
import { providers, portalUrl, presetFor, rememberModels, type Portal } from '../src/shared/provider-catalog.ts'
import { deepseek, doubao } from '../src/shared/provider-presets.ts'
import { validateAsrEndpoint, validateBaseUrl } from '../src/main/providers.ts'

const qwen=providers.find(item=>item.id==='qwen')!
const openai=providers.find(item=>item.id==='openai')!
test('官方入口限定平台和动作，拒绝任意跳转与自定义地址',()=>{
  assert.equal(new Set(providers.map(p=>p.id)).size,providers.length)
  for(const p of providers){
    if(p.baseUrl)assert.equal(p.kind==='asr'?validateAsrEndpoint(p.baseUrl,p.models[0].id):validateBaseUrl(p.baseUrl),p.baseUrl)
    if(!p.baseUrl||p.id==='ollama'||p.id==='lmstudio'){assert.throws(()=>portalUrl(p.id,'billing'));continue}
    for(const link of ['keys','billing','guide'] as const){
      const url=new URL(portalUrl(p.id,link))
      assert.equal(url.protocol,'https:')
      assert.equal(url.username+url.password,'')
    }
  }
  assert.throws(()=>portalUrl('https://example.org','keys'))
  assert.throws(()=>portalUrl('deepseek','constructor' as Portal))
  assert.equal(presetFor('asr',openai.baseUrl).id,'openai-asr')
  assert.equal(presetFor('llm',deepseek.baseUrl+'.example.org').id,'other-llm')
})
test('切换厂商后可找回旧密钥和模型，清除单一用途不影响其他平台或音频',()=>{
  const initial={llm:{url:deepseek.baseUrl,key:'previous'},asr:{url:doubao.baseUrl,key:'speech'}}
  const one=updateProviderKeys(initial,{...defaults,llmKey:'qwen-test'},doubao.baseUrl,qwen.baseUrl)
  const two=updateProviderKeys(one,{...defaults,llmKey:'text-test',asrKey:'audio-test'},openai.baseUrl,openai.baseUrl)
  const keys=JSON.parse(JSON.stringify(two))
  assert.equal(providerKey(keys,'asr',openai.baseUrl),'audio-test')
  assert.equal(providerKey(keys,'llm',openai.baseUrl),'text-test')
  assert.equal(providerKey(keys,'llm',qwen.baseUrl+'/other'),'')
  assert.equal(providerKey(keys,'asr',qwen.baseUrl),'')
  assert.deepEqual(configuredProviders(keys),['deepseek','qwen','openai','doubao','openai-asr'])
  const restored=updateProviderKeys(keys,defaults,doubao.baseUrl,deepseek.baseUrl)
  assert.deepEqual(restored.llm,initial.llm)
  assert.deepEqual(restored.asr,initial.asr)
  const cleared=updateProviderKeys(restored,{...defaults,llmKey:''},doubao.baseUrl,openai.baseUrl)
  assert.equal(providerKey(cleared,'llm',openai.baseUrl),'')
  assert.equal(providerKey(cleared,'asr',openai.baseUrl),'audio-test')
  assert.equal(providerKey(cleared,'llm',deepseek.baseUrl),'previous')
  const previous=rememberModels({...defaults,llm:{...defaults.llm,model:'chosen'}})
  assert.equal(previous.deepseek.model,'chosen')
  assert.throws(()=>updateProviderKeys(keys,{...defaults,llmKey:'bad key'},doubao.baseUrl,deepseek.baseUrl))
})
test('草稿测试只调用指定端点，使用独立的短消息与合成音，不改变保存值',async t=>{
  const calls:{url:string;auth?:string;body:Buffer}[]=[]
  const server=createServer(async(req,res)=>{
    const chunks=[]
    for await(const chunk of req)chunks.push(chunk)
    calls.push({url:req.url!,auth:req.headers.authorization,body:Buffer.concat(chunks)})
    res.setHeader('Content-Type','application/json')
    res.end(JSON.stringify(req.url?.endsWith('/audio/transcriptions')?{text:''}:{choices:[{message:{content:'test'}}]}))
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.close();server.closeAllConnections()})
  const endpoint=server.address()
  assert.ok(endpoint&&typeof endpoint==='object')
  const baseUrl='http://127.0.0.1:'+endpoint.port+'/v1'
  const saved={llm:{url:deepseek.baseUrl,key:'old'}}
  await probeProvider({kind:'llm',model:'local',baseUrl},saved)
  await probeProvider({kind:'llm',model:'new',key:'new',baseUrl},saved)
  await probeProvider({kind:'asr',model:'whisper-1',baseUrl},saved)
  await assert.rejects(probeProvider({kind:'asr-file',model:'bad',baseUrl},saved))
  assert.deepEqual(calls.map(row=>row.auth),[undefined,'Bearer new',undefined])
  assert.equal(calls[0].url,'/v1/chat/completions')
  assert.equal(JSON.parse(calls[1].body.toString()).messages.length,1)
  assert.equal(calls[2].url,'/v1/audio/transcriptions')
  assert.ok(calls[2].body.includes('RIFF'))
  assert.equal(saved.llm.key,'old')
})

test('所有预设按用途和地址隔离，切换平台保留已配置的原始密钥',()=>{
  const seen=new Set<string>()
  let keys={}
  for(const p of providers.filter(p=>p.baseUrl)){
    const name=p.kind+' '+p.baseUrl
    assert.ok(!seen.has(name));seen.add(name)
    const key=p.id+'-isolated'
    keys=updateProviderKeys(keys,{...defaults,[p.kind+'Key']:key},p.kind==='asr'?p.baseUrl:doubao.baseUrl,p.kind==='llm'?p.baseUrl:deepseek.baseUrl)
  }
  for(const p of providers.filter(p=>p.baseUrl)){
    assert.equal(providerKey(keys,p.kind,p.baseUrl),p.id+'-isolated')
    assert.equal(providerKey(keys,p.kind,p.baseUrl+'/mismatch'),'')
  }
})

test('Claude 原生协议、截图与流式回包，拒绝截断结果',async t=>{
  const {CompatibleLlm}=await import('../src/main/providers.ts')
  const llm=new CompatibleLlm({baseUrl:'https://api.anthropic.com/v1',key:'test-only',model:'claude-sonnet-4-6'})
  let truncated=false
  const original=globalThis.fetch
  t.after(()=>{globalThis.fetch=original})
  globalThis.fetch=async (url,init)=>{
    assert.equal(url,'https://api.anthropic.com/v1/messages')
    const headers=new Headers(init?.headers)
    assert.equal(headers.get('x-api-key'),'test-only')
    assert.equal(headers.has('authorization'),false)
    assert.equal(init?.redirect,'error')
    const data=JSON.parse(String(init?.body))
    assert.ok(data.system.startsWith('规则'))
    assert.equal(data.messages[0].content[0].source.data,'YQ==')
    if(!data.stream)return Response.json({stop_reason:'end_turn',content:[{type:'text',text:'{"v":1}'}]})
    const events=[{type:'content_block_delta',delta:{type:'thinking_delta',thinking:'hidden'}},
      {type:'content_block_delta',delta:{type:'text_delta',text:'收到'}},
      {type:'message_delta',delta:{stop_reason:'end_turn'}},...truncated?[]:[{type:'message_stop'}]]
    return new Response(events.map(x=>'event: '+x.type+'\ndata: '+JSON.stringify(x)+'\n\n').join(''),{headers:{'Content-Type':'text/event-stream'}})
  }
  const messages=[{role:'system' as const,content:'规则'},{role:'user' as const,content:'测试',image:'data:image/png;base64,YQ=='}]
  const signal=AbortSignal.timeout(8000)
  assert.equal(await llm.complete(messages,{signal,json:true}),'{"v":1}')
  let answer=''
  const opts={signal,onDelta:(s:string)=>{answer+=s}}
  assert.equal(await llm.complete(messages,opts),'收到')
  assert.equal(answer,'收到')
  truncated=true
  await assert.rejects(llm.complete(messages,opts),/未正常完成/)
})

test('语音平台按各自接口上传，Deepgram 使用原始音频，热词仅发送到支持提示词的平台',async t=>{
  const {CompatibleAsr}=await import('../src/main/providers.ts')
  const original=globalThis.fetch
  t.after(()=>{globalThis.fetch=original})
  for(const id of ['groq-asr','deepgram','silicon-asr','mistral-asr']){
    const p=providers.find(p=>p.id===id)!
    const service=new CompatibleAsr({baseUrl:p.baseUrl,model:p.models[0].id,key:'test-only'})
    const audio=new Uint8Array([82,73,70,70])
    globalThis.fetch=async(url,init)=>{
      const headers=new Headers(init?.headers)
      assert.equal(init?.redirect,'error')
      if(id==='deepgram'){
        assert.ok(String(url).startsWith(p.baseUrl+'/listen?model=nova-3&'))
        assert.equal(headers.get('Authorization'),'Token test-only')
        assert.deepEqual(init?.body,audio)
        return Response.json({results:{utterances:[{transcript:'test',start:0,end:1}]}})
      }
      assert.equal(headers.get('Authorization'),'Bearer test-only')
      assert.equal(url,p.baseUrl+'/audio/transcriptions')
      const body=init?.body as FormData
      assert.equal(body.get('model'),p.models[0].id)
      assert.equal(body.get('prompt'),id==='groq-asr'?'test':null)
      assert.equal(body.get('response_format'),id==='groq-asr'?'verbose_json':null)
      assert.equal(body.get('timestamp_granularities[]'),id==='groq-asr'?'segment':null)
      assert.equal(body.get('timestamp_granularities'),id==='mistral-asr'?'segment':null)
      return Response.json({text:'test'})
    }
    const results=await service.transcribeFile(audio,{words:['test'],signal:AbortSignal.timeout(3000)})
    assert.equal(results[0].text,'test')
    if(id==='deepgram')assert.equal(results[0].end,1)
  }
})
