import { providerKey } from './provider-keys.ts'
import { randomUUID } from 'node:crypto'
import { modelTasks, type ModelProfile, type ModelTask } from '../shared/types.ts'
import { CompatibleLlm, validateBaseUrl, type LlmProvider, type ProviderConfig } from './providers.ts'
import type { Store } from './database.ts'
import type { StoredKeys } from './secrets.ts'
import { defaultVisionFor } from '../shared/provider-presets.ts'

export class ModelRouter {
  constructor(private store:Store, private credentials:()=>Promise<StoredKeys>){}
  catalog(){
    const profiles=this.store.db.prepare('SELECT data FROM model_profiles ORDER BY rowid').all().map(row=>JSON.parse(String(row.data)) as ModelProfile)
    const routes=Object.fromEntries(this.store.db.prepare('SELECT task,profile FROM model_routes').all().map(row=>[row.task,row.profile])) as Partial<Record<ModelTask,string>>
    return {profiles,routes}
  }
  destinations(){
    const {profiles,routes}=this.catalog()
    const vision=this.defaultVision()
    return {...(vision?{vision}:{}),...Object.fromEntries(Object.entries(routes).flatMap(([task,id])=>{
      const profile=profiles.find(item=>item.id===id)
      return profile?[[task,{baseUrl:profile.baseUrl,model:profile.model}]]:[]
    }))}
  }
  defaultVision(){
    const settings=this.store.getSettings()
    return defaultVisionFor(settings.llm.baseUrl,settings.chatModel.trim()||settings.llm.model)
  }
  normalize(input:ModelProfile):ModelProfile{
    if(!input||typeof input.name!=='string'||typeof input.provider!=='string'||typeof input.model!=='string'||
      !input.name.trim()||!input.model.trim()||!input.provider.trim())throw Error('请填写供应商、名称和模型 ID。')
    const bounded=(value:number,min:number,max:number)=>Number.isInteger(value)&&value>=min&&value<=max
    if(!bounded(input.timeoutMs,3000,300000)||!bounded(input.contextWindow,1024,2_000_000)||
      !bounded(input.maxOutput,64,100_000)||!bounded(input.meetingRequestLimit,0,10000))throw Error('模型限制参数无效。')
    if(input.maxOutput>=input.contextWindow)throw Error('最大输出必须小于上下文窗口。')
    const id=input.id||randomUUID()
    if(!/^[\da-f-]{36}$/.test(id)||(input.id&&!this.catalog().profiles.some(item=>item.id===id)))throw Error('模型不存在。')
    return {id,name:input.name.trim().slice(0,100),provider:input.provider.trim().slice(0,80),
      baseUrl:validateBaseUrl(input.baseUrl),model:input.model.trim().slice(0,100),
      contextWindow:input.contextWindow,maxOutput:input.maxOutput,timeoutMs:input.timeoutMs,
      json:input.json===true,vision:input.vision===true,tools:input.tools===true,meetingRequestLimit:input.meetingRequestLimit}
  }
  save(profile:ModelProfile){this.store.db.prepare('INSERT INTO model_profiles VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(profile.id,JSON.stringify(profile))}
  route(task:ModelTask,id:string){
    if(!modelTasks.includes(task))throw Error('任务无效。')
    if(!id){this.store.db.prepare('DELETE FROM model_routes WHERE task=?').run(task);return}
    const profile=this.catalog().profiles.find(item=>item.id===id)
    if(!profile)throw Error('模型不存在。')
    if(['analysis','brief','translation'].includes(task)&&!profile.json)throw Error('该任务需要模型支持结构化输出。')
    if(task==='vision'&&!profile.vision)throw Error('截图分析需要图片输入能力。')
    this.store.db.prepare('INSERT OR REPLACE INTO model_routes VALUES(?,?)').run(task,id)
  }
  profileFor(task:ModelTask){
    const {profiles,routes}=this.catalog()
    return profiles.find(item=>item.id===routes[task])
  }
  async config(profile:ModelProfile):Promise<ProviderConfig>{
    const keys=await this.credentials()
    const saved=keys['model:'+profile.id as `model:${string}`]
    const key=saved?.url===profile.baseUrl?saved.key:providerKey(keys,'llm',profile.baseUrl)
    if(!key&&!['127.0.0.1','localhost','[::1]'].includes(new URL(profile.baseUrl).hostname))throw Error('该模型没有可用的 API Key。')
    return {...profile,key,maxTokens:profile.maxOutput}
  }
  provider(config:ProviderConfig,profile?:ModelProfile,meetingId?:string):LlmProvider{
    const api=new CompatibleLlm(config)
    if(!profile||!meetingId)return api
    return {complete:(messages,options)=>{
      if(options.signal.aborted)throw Error('请求已取消。')
      const estimatedTokens=messages.reduce((sum,item)=>sum+Math.ceil(Buffer.byteLength(item.content)/3)+(item.image?1100:0),0)
      if(estimatedTokens+profile.maxOutput>profile.contextWindow)throw Error('资料超过当前模型的上下文范围。')
      if(profile.meetingRequestLimit){
        const state=this.store.db.prepare('SELECT count FROM model_usage WHERE meeting_id=? AND profile=?').get(meetingId,profile.id)
        if(Number(state?.count??0)>=profile.meetingRequestLimit)throw Error('此会议已达到所选模型的调用次数上限。')
        this.store.db.prepare('INSERT INTO model_usage VALUES(?,?,1) ON CONFLICT(meeting_id,profile) DO UPDATE SET count=count+1').run(meetingId,profile.id)
      }
      return api.complete(messages,options)
    }}
  }
}
