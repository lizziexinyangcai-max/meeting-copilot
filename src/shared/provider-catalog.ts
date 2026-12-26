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
const groq={keys:'https://console.groq.com/keys',billing:'https://console.groq.com/settings/billing',guide:'https://console.groq.com/docs/openai',pricing:'https://console.groq.com/docs/models'}
const silicon={keys:'https://cloud.siliconflow.cn/account/ak',billing:'https://cloud.siliconflow.cn/account/charge',guide:'https://docs.siliconflow.cn/docs/api/chat-completions-post',pricing:'https://siliconflow.cn/zh-cn/pricing'}
const mistral={keys:'https://console.mistral.ai/api-keys',billing:'https://console.mistral.ai/billing',guide:'https://docs.mistral.ai/getting-started/quickstart',pricing:'https://mistral.ai/pricing'}
const moreText:Preset[]=[
  {id:'ark',kind:'llm',name:'豆包大模型',tag:'火山方舟',baseUrl:'https://ark.cn-beijing.volces.com/api/v3',
    description:'使用北京区方舟 API Key。可手填已开通的接入点 ID。与豆包语音分开授权。',
    models:options('doubao-seed-2-1-lite-260915'),
    links:{keys:'https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey',billing:'https://console.volcengine.com/finance/fund/recharge',guide:'https://docs.volcengine.com/docs/ark/compatible-with-openai-sdk?lang=zh',pricing:'https://docs.volcengine.com/docs/ark/model-pricing?lang=zh'}},
  {id:'glm',kind:'llm',name:'智谱 GLM',tag:'大模型开放平台',baseUrl:'https://open.bigmodel.cn/api/paas/v4',
    description:'用标准 API 密钥。可用 Flash 做高频摘要，完整纪要单独选择 GLM-5.4。',
    models:options('glm-5.4','glm-4.7-flash'),chatModel:'glm-4.7-flash',
    links:{keys:'https://bigmodel.cn/usercenter/proj-mgmt/apikeys',billing:'https://bigmodel.cn/finance/recharge',guide:'https://docs.bigmodel.cn/cn/guide/start/quick-start',pricing:'https://docs.bigmodel.cn/cn/guide/start/pricing'}},
  {id:'minimax',kind:'llm',name:'MiniMax',tag:'中国内地',baseUrl:'https://api.minimax.cn/v1',
    description:'使用国内开放平台按量计费的密钥。按任务选择 M4 或 Flash。',
    models:options('MiniMax-M4','MiniMax-M3.1-Flash'),chatModel:'MiniMax-M3.1-Flash',
    links:{keys:'https://platform.minimax.cn/user-center/basic-information/interface-key',billing:'https://platform.minimax.cn/user-center/payment/overview',guide:'https://platform.minimax.cn/docs/api-reference/text-openai-api',pricing:'https://platform.minimax.cn/docs/guides/pricing-paygo'}},
  {id:'tencent',kind:'llm',name:'腾讯混元',tag:'TokenHub',baseUrl:'https://tokenhub.tencentmaas.com/v1',
    description:'使用腾讯云 TokenHub 的 API Key。自建服务可手动填写服务 ID。',
    models:options('hy3'),links:{keys:'https://console.cloud.tencent.com/tokenhub',billing:'https://console.cloud.tencent.com/expense/recharge',guide:'https://cloud.tencent.com/document/product/1823/130090',pricing:'https://cloud.tencent.com/product/tokenhub/pricing'}},
  {id:'baidu',kind:'llm',name:'文心 ERNIE',tag:'百度千帆',baseUrl:'https://qianfan.baidubce.com/v2',
    description:'在百度智能云千帆创建有模型权限的 API Key，使用 v2 接口。',
    models:options('ernie-5.1'),links:{keys:'https://console.bce.baidu.com/iam/#/iam/apikey/list',billing:'https://console.bce.baidu.com/finance/#/finance/cash/recharge',guide:'https://cloud.baidu.com/doc/qianfan-docs/s/Fm9l6ocai',pricing:'https://cloud.baidu.com/doc/qianfan/s/6mwbj2igg'}},
  {id:'silicon',kind:'llm',name:'硅基流动',tag:'SiliconCloud',baseUrl:'https://api.siliconflow.cn/v1',
    description:'模型由硅基流动托管。请填写平台完整模型 ID，包含斜杠前的组织名。',
    models:options('deepseek-ai/DeepSeek-V4-Flash'),links:silicon},
  {id:'claude',kind:'llm',name:'Claude',tag:'Anthropic',baseUrl:'https://api.anthropic.com/v1',
    description:'使用 Anthropic 控制台 API Key。通过原生 Messages 接口处理文本和截图。',
    models:options('claude-sonnet-4-6','claude-haiku-4-5-20251001'),chatModel:'claude-haiku-4-5-20251001',
    links:{keys:'https://platform.claude.com/settings/keys',billing:'https://platform.claude.com/settings/billing',guide:'https://platform.claude.com/docs/en/api/overview',pricing:'https://platform.claude.com/docs/en/about-claude/pricing'}},
  {id:'gemini',kind:'llm',name:'Gemini',tag:'Google AI Studio',baseUrl:'https://generativelanguage.googleapis.com/v1beta/openai',
    description:'选择 Google AI Studio 项目的 API Key。敏感资料请先核对项目的数据使用条款和计费层级。',
    models:options('gemini-helium','gemini-4-neon'),
    links:{keys:'https://aistudio.google.com/apikey',billing:'https://aistudio.google.com/billing',guide:'https://ai.google.dev/gemini-api/docs/openai',pricing:'https://ai.google.dev/gemini-api/docs/pricing'}},
  {id:'grok',kind:'llm',name:'Grok',tag:'xAI',baseUrl:'https://api.grok.com/v1',models:options('grok-4.7'),
    description:'在开发者控制台创建团队密钥，确认可使用 Chat Completions。',
    links:{keys:'https://console.x.ai/',billing:'https://console.x.ai/',guide:'https://docs.x.ai/developers/quickstart',pricing:'https://docs.x.ai/developers/models'}},
  {id:'mistral',kind:'llm',name:'Mistral',tag:'La Plateforme',baseUrl:'https://api.mistral.ai/v1',
    description:'使用 Mistral 控制台的 API Key，选择文字模型。Voxtral 需在语音转写里配置。',
    models:options('mistral-small-2603'),links:mistral},
  {id:'groq',kind:'llm',name:'Groq',tag:'Llama',baseUrl:'https://api.groq.com/openai/v1',
    description:'使用 GroqCloud 密钥。免费与付费账户有不同速率限制。',
    models:options('llama-3.3-70b-versatile'),links:groq},
  {id:'openrouter',kind:'llm',name:'OpenRouter',tag:'多模型路由',baseUrl:'https://openrouter.ai/api/v1',
    description:'请求会经 OpenRouter 转发给下游服务商。请先核对路由与隐私策略，再填写完整模型 ID。',
    models:options('anthropic/claude-sonnet-4.6','openai/gpt-5-mini'),
    links:{keys:'https://openrouter.ai/settings/keys',billing:'https://openrouter.ai/settings/credits',guide:'https://openrouter.ai/docs/quickstart',pricing:'https://openrouter.ai/models'}},
  {id:'lmstudio',kind:'llm',name:'LM Studio',tag:'本机服务',baseUrl:'http://localhost:1234/v1',models:[],
    description:'在本机启动 LM Studio 的开发者服务器，加载模型后填写模型 ID。端口不同可用自定义地址。',
    links:{guide:'https://lmstudio.ai/docs/developer/openai-compat'}},
]
const moreAudio:Preset[]=[
  {id:'groq-asr',kind:'asr',name:'Groq',tag:'Whisper',baseUrl:'https://api.groq.com/openai/v1',
    models:options('whisper-large-v3-turbo','whisper-large-v3'),description:'分段上传音频，支持时间戳。每次请求最少按 10 秒计费，实时转写会等分段完成。',
    links:{...groq,guide:'https://console.groq.com/docs/speech-to-text',pricing:'https://console.groq.com/docs/speech-to-text'}},
  {id:'silicon-asr',kind:'asr',name:'硅基流动',tag:'SenseVoice',baseUrl:'https://api.siliconflow.cn/v1',
    models:options('FunAudioLLM/SenseVoiceSmall','TeleAI/TeleSpeechASR'),description:'分段识别，按音频块定位。不发送热词，不返回声纹标签。',links:{...silicon,guide:'https://docs.siliconflow.cn/docs/api/audio-transcriptions-post'}},
  {id:'mistral-asr',kind:'asr',name:'Mistral',tag:'Voxtral',baseUrl:'https://api.mistral.ai/v1',
    models:options('voxtral-mini-latest'),description:'使用 Voxtral 分段转写，按模型返回的片段时间回听。不发送热词。',links:{...mistral,guide:'https://docs.mistral.ai/api/endpoint/audio/transcriptions'}},
  {id:'deepgram',kind:'asr',name:'Deepgram',tag:'Nova-3',baseUrl:'https://api.deepgram.com/v1',
    models:options('nova-3'),description:'多语言分段转写，自动添加标点，按发言片段回听。不发送热词。',links:{keys:'https://console.deepgram.com/',billing:'https://console.deepgram.com/',guide:'https://developers.deepgram.com/reference/speech-to-text/listen-pre-recorded',pricing:'https://deepgram.com/pricing'}},
]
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
  ...moreText,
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
  ...moreAudio,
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
  if(!provider||!['keys','billing','guide','pricing'].includes(action))throw Error('无效的服务入口。')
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
