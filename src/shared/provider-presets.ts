export const doubao = {
  baseUrl:'wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_async',
  model:'volc.seedasr.sauc.duration',
}
export const doubaoConcurrent = 'volc.seedasr.sauc.concurrent'
export const deepseek = {
  baseUrl:'https://api.deepseek.com',
  model:'deepseek-v4-pro',
  chatModel:'deepseek-flash',
}

const visualModels=new Map<string,string[]>([
  [deepseek.baseUrl,[deepseek.chatModel]],[deepseek.baseUrl+'/v1',[deepseek.chatModel]],
  ['https://api.anthropic.com/v1',['claude-sonnet-4-6','claude-haiku-4-5-20251001']],
  ['https://generativelanguage.googleapis.com/v1beta/openai',['gemini-helium','gemini-4-neon']],
  ['https://ark.cn-beijing.volces.com/api/v3',['doubao-seed-2-1-lite-260915']],
  ['https://open.bigmodel.cn/api/paas/v4',['glm-5.4']],
  ['https://api.minimax.cn/v1',['MiniMax-M4','MiniMax-M3.1-Flash']],
  ['https://api.mistral.ai/v1',['mistral-small-2603']],
  ['https://api.openai.com/v1',['gpt-5-mini','gpt-5.4-mini']],
])
export function defaultVisionFor(baseUrl:string,model:string) {
  const endpoint=baseUrl.replace(/\/+$/,'')
  return visualModels.get(endpoint)?.includes(model)?{baseUrl:endpoint,model}:undefined
}

export const doubaoFile = {
  baseUrl:'https://openspeech.bytedance.com/api/v3/auc/bigmodel/recognize/flash',
  model:'volc.bigasr.auc_turbo',
}
export const doubaoStandard = {
  baseUrl:'https://openspeech.bytedance.com/api/v3/auc/bigmodel/submit',
  model:'volc.seedasr.auc',
}
