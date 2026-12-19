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

export function defaultVisionFor(baseUrl:string,model:string) {
  const endpoint=baseUrl.replace(/\/+$/,'')
  return (endpoint===deepseek.baseUrl||endpoint===deepseek.baseUrl+'/v1')&&model===deepseek.chatModel
    ?{baseUrl:endpoint,model}:undefined
}

export const doubaoFile = {
  baseUrl:'https://openspeech.bytedance.com/api/v3/auc/bigmodel/recognize/flash',
  model:'volc.bigasr.auc_turbo',
}
export const doubaoStandard = {
  baseUrl:'https://openspeech.bytedance.com/api/v3/auc/bigmodel/submit',
  model:'volc.seedasr.auc',
}
