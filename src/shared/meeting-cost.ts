import { presetFor, providers } from './provider-catalog.ts'
import { deepseek, doubao, doubaoConcurrent } from './provider-presets.ts'
import type { ModelDestination, Settings } from './types.ts'

export const priceDate='2026-12-19'
type Guide={provider:string;model:string;name:string;use:string;benefit:string;limit:string}
type TextRate=Guide&{input?:number;output?:number;usd?:boolean}
type AudioRate=Guide&{hour?:number;usd?:boolean;monthly?:number}
export const texts:TextRate[]=[
  {provider:'deepseek',model:deepseek.chatModel,name:'DeepSeek Flash',input:2,output:8,use:'会中摘要、追问',benefit:'高频更新比 Pro 省钱',limit:'复杂财务推导建议再用 Pro 复核'},
  {provider:'deepseek',model:deepseek.model,name:'DeepSeek V4 Pro',input:9,output:27,use:'投委会纪要、风险梳理',benefit:'适合集中分析多条论据',limit:'频繁追问会放大输入成本'},
  {provider:'qwen',model:'qwen-flash',name:'千问 Flash',input:0.15,output:1.5,use:'例会、行动项提取',benefit:'适合高频短摘要',limit:'长材料中的冲突需重点复核'},
  {provider:'qwen',model:'qwen-plus',name:'千问 Plus',input:0.8,output:2,use:'访谈纪要、中文问答',benefit:'整理长文的输出成本低',limit:'单请求超过 128K 会进入更高价档'},
  {provider:'qwen',model:'qwen-max',name:'千问 Max',input:2.4,output:9.6,use:'专题分析、短篇尽调',benefit:'适合集中比较多个观点',limit:'比 Plus 贵，长会需关注上下文上限'},
  {provider:'kimi',model:'kimi-k3.1-pro',name:'Kimi K3.1 Pro',input:13,output:68,use:'长访谈、材料交叉核对',benefit:'支持百万级上下文',limit:'重复输入大段材料成本较高'},
  {provider:'kimi',model:'kimi-k3.1-pro-highspeed',name:'Kimi K3.1 Pro 高速版',input:26,output:136,use:'需要快速反馈的深度访谈',benefit:'兼顾长上下文和响应速度',limit:'输入和输出单价均为标准版两倍'},
  {provider:'openai',model:'gpt-5-mini',name:'GPT-5 mini',usd:true,input:0.25,output:2,use:'英文例会、固定格式提取',benefit:'比 5.4 mini 便宜',limit:'推理用量会增加输出费用'},
  {provider:'openai',model:'gpt-5.4-mini',name:'GPT-5.4 mini',usd:true,input:0.75,output:4.5,use:'跨语言问答、复杂纪要',benefit:'适合多步骤整理',limit:'频繁生成长答案比 5 mini 贵'},
  {provider:'ark',model:'doubao-seed-2-1-lite-260915',name:'豆包 Seed 2.1 Lite',input:0.8,output:2.4,use:'看图问答、中文访谈',benefit:'支持图文输入',limit:'这里只估算文字部分'},
  {provider:'glm',model:'glm-5.4',name:'GLM-5.4',input:8,output:28,use:'长材料尽调',benefit:'支持图文材料',limit:'连续分析长文本费用较高'},
  {provider:'glm',model:'glm-4.7-flash',name:'GLM-4.7 Flash',input:0,output:0,use:'提取待办、短摘要',benefit:'公开免费档',limit:'受平台并发与可用额度限制'},
  {provider:'minimax',model:'MiniMax-M4',name:'MiniMax M4',input:5,output:20,use:'技术访谈',benefit:'适合长材料和截图',limit:'深度思考耗时另计'},
  {provider:'minimax',model:'MiniMax-M3.1-Flash',name:'MiniMax M3.1 Flash',input:1,output:4,use:'会议问答',benefit:'输出单价低于 M4',limit:'需核对平台套餐'},
  {provider:'tencent',model:'hy3',name:'腾讯混元 Hy3',use:'中文业务会',benefit:'可沿用 TokenHub 账户',limit:'按账户服务档核价'},
  {provider:'baidu',model:'ernie-5.1',name:'文心 ERNIE 5.1',use:'中文材料整理',benefit:'可沿用千帆工作空间',limit:'检查模型权限和额度'},
  {provider:'silicon',model:'deepseek-ai/DeepSeek-V4-Flash',name:'硅基流动 · DeepSeek',use:'多模型对比',benefit:'可切换平台托管模型',limit:'按硅基流动计费'},
  {provider:'claude',model:'claude-sonnet-4-6',name:'Claude Sonnet 4.6',input:3,output:15,usd:true,use:'深度纪要、图片分析',benefit:'支持图文混合输入',limit:'长输出需控制预算'},
  {provider:'claude',model:'claude-haiku-4-5-20251001',name:'Claude Haiku 4.5',input:1,output:5,usd:true,use:'快速问答',benefit:'成本低于 Sonnet',limit:'复杂条款建议复核'},
  {provider:'gemini',model:'gemini-helium',name:'Gemini Helium',input:1.5,output:7.5,usd:true,use:'多语言会议与截图',benefit:'支持多模态输入',limit:'按付费档估算'},
  {provider:'gemini',model:'gemini-4-neon',name:'Gemini 4 Neon',input:3,output:15,usd:true,use:'复杂材料对照',benefit:'可组合图文',limit:'思考输出另占用额度'},
  {provider:'grok',model:'grok-4.7',name:'Grok 4.7',input:2,output:6,usd:true,use:'英文技术研讨',benefit:'适合长文本',limit:'问答不包含联网搜索'},
  {provider:'mistral',model:'mistral-small-2603',name:'Mistral Small 4',input:0.15,output:0.6,usd:true,use:'多语种纪要',benefit:'可处理截图',limit:'留意固定版本生命周期'},
  {provider:'groq',model:'llama-3.3-70b-versatile',name:'Groq · Llama 3.3',use:'英文追问',benefit:'支持 JSON 输出',limit:'注意账户速率限制'},
  {provider:'openrouter',model:'anthropic/claude-sonnet-4.6',name:'OpenRouter · Sonnet',use:'跨平台比较',benefit:'多上游可选',limit:'需核查实际路由与费用'},
  {provider:'openrouter',model:'openai/gpt-5-mini',name:'OpenRouter · GPT-5 mini',use:'英文提炼',benefit:'统一账户用量',limit:'下游隐私政策不同'},
]
export const audio:AudioRate[]=[
  {provider:'doubao',model:doubao.model,name:'豆包 2.0 小时版',hour:1,use:'中文会议、边说边看',benefit:'流式返回，按音频时长付费',limit:'会后文件识别需另外开通'},
  {provider:'doubao',model:doubaoConcurrent,name:'豆包 2.0 并发版',monthly:500,use:'持续高负载转写',benefit:'已购并发内不另收时长费',limit:'按并发包月，双路需考虑并发数'},
  {provider:'openai-asr',model:'gpt-4o-mini-transcribe',name:'GPT-4o mini Transcribe',usd:true,hour:0.18,use:'英文访谈、分段转写',benefit:'每分钟预估费用比 Whisper 低',limit:'按量折算，等录音分段后出字'},
  {provider:'openai-asr',model:'whisper-1',name:'Whisper',usd:true,hour:0.36,use:'多语言录音',benefit:'按分钟计价，预算直观',limit:'分段返回，单价高于 mini 转写'},
  {provider:'groq-asr',model:'whisper-large-v3-turbo',name:'Groq Whisper Turbo',usd:true,hour:0.04,use:'批量转写',benefit:'支持片段定位',limit:'每次至少计 10 秒'},
  {provider:'groq-asr',model:'whisper-large-v3',name:'Groq Whisper V3',usd:true,hour:0.111,use:'多语言访谈',benefit:'支持片段定位',limit:'每次至少计 10 秒'},
  {provider:'silicon-asr',model:'FunAudioLLM/SenseVoiceSmall',name:'硅基流动 SenseVoice',use:'短句转写',benefit:'按段识别',limit:'仅按音频块定位'},
  {provider:'silicon-asr',model:'TeleAI/TeleSpeechASR',name:'硅基流动 TeleSpeech',use:'中文录音',benefit:'分段返回',limit:'不传热词'},
  {provider:'mistral-asr',model:'voxtral-mini-latest',name:'Voxtral Mini',use:'多语言录音',benefit:'支持时间戳',limit:'按当前版本核价'},
  {provider:'deepgram',model:'nova-3',name:'Deepgram Nova-3',use:'多语言对话',benefit:'按发言定位',limit:'按文件识别多语种档核价'},
]
export type Selection={asr:ModelDestination;llm:ModelDestination;chat:string}
export type Plan=Selection&{id:string;title:string;purpose:string}
function plan(id:string,title:string,purpose:string,provider:string,model:string,chat:string,asr=doubao.model,speech=asr===doubao.model?'doubao':'openai-asr'):Plan{
  const base=(id:string)=>providers.find(p=>p.id===id)!.baseUrl
  return {id,title,purpose,llm:{baseUrl:base(provider),model},chat,asr:{baseUrl:base(speech),model:asr}}
}
export const plans=[
  plan('daily','日常例会','控制高频摘要成本，整理待办。','qwen','qwen-plus','qwen-flash'),
  plan('research','投资尽调','会中快速追问，会后梳理证据。','deepseek',deepseek.model,deepseek.chatModel),
  plan('global','英文访谈','分段转写，整理英文讨论要点。','openai','gpt-5.4-mini','gpt-5-mini','gpt-4o-mini-transcribe'),
  plan('materials','长文研读','结合已授权的长材料核对细节。','kimi','kimi-k3.1-pro','kimi-k3.1-pro'),
  plan('local-cn','中文轻量','Flash 做高频摘录，GLM 整理纪要。','glm','glm-5.4','glm-4.7-flash'),
  plan('intl-research','跨境访谈','Groq 分段转写，Claude 整理与问答。','claude','claude-sonnet-4-6','claude-haiku-4-5-20251001','whisper-large-v3-turbo','groq-asr'),
]
export const standardUsage={tracks:1,calls:180,questions:3,minutes:true,offPeak:false,exchange:7}
export type Usage=typeof standardUsage
type Cost=number|undefined
export function textRate(rate:TextRate,offPeak:boolean){
  if(rate.input===undefined||rate.output===undefined)return undefined
  const factor=rate.provider==='deepseek'&&offPeak?0.5:1
  return {input:rate.input*factor,output:rate.output*factor}
}
export function quote(selected:Selection,usage:Usage,overrides:Settings['taskDestinations']={}){
  const fx=(usd?:boolean)=>usd?usage.exchange:1
  const speech=audio.find(r=>r.provider===presetFor('asr',selected.asr.baseUrl).id&&r.model===selected.asr.model)
  const chat={baseUrl:selected.llm.baseUrl,model:selected.chat.trim()||selected.llm.model}
  const charge=(target:ModelDestination,count:number,input:number,output:number):Cost=>{
    if(!count)return 0
    const provider=presetFor('llm',target.baseUrl).id
    const row=texts.find(r=>r.provider===provider&&r.model===target.model.trim())
    if(!row)return undefined
    const price=textRate(row,usage.offPeak)
    if(!price)return undefined
    return count*(price.input*input+price.output*output)*fx(row.usd)/1_000_000
  }
  const asr=usage.tracks===0?0:speech?.hour===undefined?undefined:speech.hour*usage.tracks*fx(speech.usd)
  const analysis=charge(overrides.analysis??chat,usage.calls,2000,250)
  const questions=charge(overrides.chat??chat,usage.questions,4000,500)
  const minutes=charge(overrides.documents??selected.llm,usage.minutes?1:0,18000,2000)
  const total=[asr,analysis,questions,minutes].reduce<Cost>((a,b)=>a===undefined||b===undefined?undefined:a+b,0)
  return {asr,analysis,questions,minutes,total}
}
export function yuan(cost:Cost){
  if(cost===undefined)return '待核价'
  if(cost>0&&cost<0.01)return '< ¥0.01'
  return '¥'+cost.toFixed(2)
}
