import { awCredit, awLicence } from './aw-index.ts'
import { deepseek, doubao, doubaoConcurrent } from './provider-presets.ts'

export type ServiceKind='asr'|'llm'
export type Portal='keys'|'billing'|'guide'|'pricing'|'source'
type Option={id:string;label:string}
export interface Preset {
  id:string; kind:ServiceKind;name:string;tag:string;description:string
  baseUrl:string;models:Option[];chatModel?:string;links:Partial<Record<Portal,string>>
}
const openai={
  keys:'https://platform.openai.com/api-keys',
  billing:'https://platform.openai.com/settings/organization/billing/overview',
  guide:'https://help.openai.com/en/articles/8264644-setting-up-and-managing-prepaid-api-billing',
}
const options=(...ids:string[])=>ids.map(id=>({id,label:id}))
export const providers:Preset[]=[
  {id:'deepseek',kind:'llm',name:'DeepSeek',tag:'Pro / Flash',
    description:'使用 DeepSeek 开放平台账号。可为完整纪要和实时问答分别选模型。',
    baseUrl:deepseek.baseUrl,models:options(deepseek.model,deepseek.chatModel),chatModel:deepseek.chatModel,
    links:{keys:'https://platform.deepseek.com/api_keys',billing:'https://platform.deepseek.com/top_up',guide:'https://api-docs.deepseek.com/zh-cn/quick_start/pricing/'}},
  {id:'qwen',kind:'llm',name:'通义千问',tag:'阿里云百炼',
    description:'先开通百炼模型服务，使用华北 2（北京）的 API Key。其他地域请选自定义地址。',
    baseUrl:'https://dashscope.aliyuncs.com/compatible-mode/v1',models:options('qwen-plus','qwen-flash','qwen-max'),
    links:{keys:'https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key',billing:'https://usercenter2.aliyun.com/finance/fund-management/recharge',guide:'https://help.aliyun.com/zh/model-studio/get-api-key'}},
  {id:'kimi',kind:'llm',name:'Kimi',tag:'月之暗面',
    description:'在 Kimi API 开放平台管理用量，使用中国内地接口的密钥。请按账号权限选择模型。',
    baseUrl:'https://api.moonshot.cn/v1',models:options('kimi-k3.1-pro','kimi-k3.1-pro-highspeed'),
    links:{keys:'https://platform.kimi.com/console/api-keys',billing:'https://platform.kimi.com/console/recharge',guide:'https://platform.kimi.com/docs/get-api-key'}},
  {id:'openai',kind:'llm',name:'OpenAI',tag:'GPT',
    description:'在 OpenAI API 平台选择对应组织并设置账单。ChatGPT 订阅与 API 分开计费。',
    baseUrl:'https://api.openai.com/v1',models:options('gpt-5.4-mini','gpt-5-mini'),links:openai},
  {id:'ollama',kind:'llm',name:'Ollama',tag:'本机服务',
    description:'先启动本机 Ollama，填写已安装的模型名称。使用本地模型无需充值或密钥。',
    baseUrl:'http://localhost:11434/v1',models:[],links:{guide:'https://docs.ollama.com/api/openai-compatibility'}},
  {id:'other-llm',kind:'llm',name:'自定义',tag:'兼容接口',description:'填写兼容 OpenAI Chat Completions 的服务根地址和模型 ID。请自行核实服务商和费用。',baseUrl:'',models:[],links:{}},
  {id:'doubao',kind:'asr',name:'豆包语音',tag:'实时与文件',
    description:'在火山引擎语音控制台开通流式或录音文件识别，再创建语音专用密钥。充值不会自动开通模型权限。',
    baseUrl:doubao.baseUrl,models:[{id:doubao.model,label:'豆包 2.0 · 小时版'},{id:doubaoConcurrent,label:'豆包 2.0 · 并发版'}],
    links:{keys:'https://console.volcengine.com/speech/new/setting/apikeys?projectName=default',billing:'https://console.volcengine.com/finance/fund/recharge',guide:'https://console.volcengine.com/speech/'}},
  {id:'openai-asr',kind:'asr',name:'OpenAI',tag:'分段转写',
    description:'使用音频转写 API，录音时按段发送。语音密钥单独填写，不自动复用文字服务的密钥。',
    baseUrl:'https://api.openai.com/v1',models:options('whisper-1','gpt-4o-mini-transcribe'),links:openai},
  {id:'other-asr',kind:'asr',name:'自定义',tag:'兼容接口',description:'使用兼容 OpenAI Audio Transcriptions 的分段转写服务。请自行核实服务商和费用。',baseUrl:'',models:[],links:{}},
]
export function presetFor(kind:ServiceKind,url:string){
  return providers.find(p=>p.kind===kind&&p.baseUrl&&p.baseUrl===url.trim().replace(/\/+$/,''))??providers.find(p=>p.id==='other-'+kind)!
}
const pricing:Record<string,string>={
  deepseek:'https://api-docs.deepseek.com/zh-cn/quick_start/pricing/',
  qwen:'https://help.aliyun.com/zh/model-studio/model-pricing',
  kimi:'https://platform.kimi.com/docs/pricing/chat',
  openai:'https://developers.openai.com/api/docs/pricing/',
  'openai-asr':'https://developers.openai.com/api/docs/pricing/',
  doubao:'https://docs.volcengine.com/docs/doubao-voice/billing-instructions?lang=zh',
}
export function portalUrl(id:string,action:Portal){
  if(id==='aw'){
    if(action==='source')return awCredit
    if(action==='guide')return awLicence
  }
  if(id==='aa'){
    if(action==='guide')return 'https://artificialanalysis.ai/leaderboards/models'
    if(action==='source')return 'https://artificialanalysis.ai/'
  }
  if(action==='pricing'&&Object.hasOwn(pricing,id))return pricing[id]
  const provider=providers.find(p=>p.id===id)
  if(!provider||!['keys','billing','guide'].includes(action))throw Error('无效的服务入口。')
  const url=provider.links[action]
  if(!url||new URL(url).protocol!=='https:')throw Error('该服务没有对应的官方入口。')
  return url
}
export type Probe={kind:ServiceKind|'asr-file';baseUrl:string;model:string;key?:string;fileKey?:string}
export type Remembered=Record<string,{model:string;chatModel?:string}>
export function rememberModels(previous:{asr:{baseUrl:string;model:string};llm:{baseUrl:string;model:string};chatModel:string;remembered?:Remembered}){
  const remembered:Remembered={...previous.remembered}
  for(const kind of ['llm','asr'] as const){
    const p=presetFor(kind,previous[kind].baseUrl)
    if(p.baseUrl)remembered[p.id]={model:previous[kind].model,...(kind==='llm'?{chatModel:previous.chatModel}:{})}
  }
  return remembered
}
