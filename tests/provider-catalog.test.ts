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
    if(!p.baseUrl||p.id==='ollama'){assert.throws(()=>portalUrl(p.id,'billing'));continue}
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
