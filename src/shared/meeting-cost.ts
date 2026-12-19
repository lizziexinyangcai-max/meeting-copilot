import { presetFor, providers } from './provider-catalog.ts'
import { deepseek, doubao, doubaoConcurrent } from './provider-presets.ts'
import type { ModelDestination, Settings } from './types.ts'

export const priceDate='2026-12-19'
type Guide={provider:string;model:string;name:string;use:string;benefit:string;limit:string}
type TextRate=Guide&{input:number;output:number;usd?:boolean}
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
]
export const audio:AudioRate[]=[
  {provider:'doubao',model:doubao.model,name:'豆包 2.0 小时版',hour:1,use:'中文会议、边说边看',benefit:'流式返回，按音频时长付费',limit:'会后文件识别需另外开通'},
  {provider:'doubao',model:doubaoConcurrent,name:'豆包 2.0 并发版',monthly:500,use:'持续高负载转写',benefit:'已购并发内不另收时长费',limit:'按并发包月，双路需考虑并发数'},
  {provider:'openai-asr',model:'gpt-4o-mini-transcribe',name:'GPT-4o mini Transcribe',usd:true,hour:0.18,use:'英文访谈、分段转写',benefit:'每分钟预估费用比 Whisper 低',limit:'按量折算，等录音分段后出字'},
  {provider:'openai-asr',model:'whisper-1',name:'Whisper',usd:true,hour:0.36,use:'多语言录音',benefit:'按分钟计价，预算直观',limit:'分段返回，单价高于 mini 转写'},
]
export type Selection={asr:ModelDestination;llm:ModelDestination;chat:string}
export type Plan=Selection&{id:string;title:string;purpose:string}
function plan(id:string,title:string,purpose:string,provider:string,model:string,chat:string,asr=doubao.model):Plan{
  const base=(id:string)=>providers.find(p=>p.id===id)!.baseUrl
  return {id,title,purpose,llm:{baseUrl:base(provider),model},chat,asr:{baseUrl:base(asr===doubao.model?'doubao':'openai-asr'),model:asr}}
}
export const plans=[
  plan('daily','日常例会','控制高频摘要成本，整理待办。','qwen','qwen-plus','qwen-flash'),
  plan('research','投资尽调','会中快速追问，会后梳理证据。','deepseek',deepseek.model,deepseek.chatModel),
  plan('global','英文访谈','分段转写，整理英文讨论要点。','openai','gpt-5.4-mini','gpt-5-mini','gpt-4o-mini-transcribe'),
  plan('materials','长文研读','结合已授权的长材料核对细节。','kimi','kimi-k3.1-pro','kimi-k3.1-pro'),
]
export const standardUsage={tracks:1,calls:180,questions:3,minutes:true,offPeak:false,exchange:7}
export type Usage=typeof standardUsage
type Cost=number|undefined
export function textRate(rate:TextRate,offPeak:boolean){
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
