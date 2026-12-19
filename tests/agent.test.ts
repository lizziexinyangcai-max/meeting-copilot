import assert from 'node:assert/strict'
import test from 'node:test'
import { Store } from '../src/main/database.ts'
import { AgentPolicies, ContextEngine, MeetingStateManager, MeetingTools } from '../src/main/agent.ts'
import { Knowledge } from '../src/main/knowledge.ts'
import { ModelRouter } from '../src/main/model-router.ts'
import { defaultVisionFor } from '../src/shared/provider-presets.ts'
import { mergeInsights } from '../src/main/insights.ts'
import type { MeetingFields, Segment } from '../src/shared/types.ts'

const fields:MeetingFields={title:'公司访谈',company:'海风系统',industry:'',type:'其他',startedAt:'',location:'',interviewee:'',
  participants:'',tags:'',background:'',project:'海风项目',templateId:'pitch',privateMode:false}

test('全局、项目、单场分析配置覆盖，项目匹配不直接覆盖会议数据',()=>{
  const store=new Store(':memory:')
  try{
    const policies=new AgentPolicies(store)
    policies.save('global','',{summary:false,questions:true,cadence:'low'})
    policies.save('project','海风项目',{summary:true,metrics:true})
    const one=store.create(fields).meeting
    policies.save('meeting',one.id,{metrics:false,cadence:'manual'})
    assert.equal(policies.read('meeting',one.id).effective.summary,true)
    assert.equal(policies.read('meeting',one.id).effective.metrics,false)
    assert.equal(policies.read('meeting',one.id).effective.cadence,'manual')
    const two=store.create({...fields,title:'海风系统访谈',project:''}).meeting
    const state=new MeetingStateManager(store)
    assert.equal(state.projectCandidates(two)[0].project,'海风项目')
    assert.equal(store.get(two.id).project,'')
    assert.equal(policies.read('meeting',two.id).effective.summary,false)
    store.delete(one.id)
    assert.equal(store.db.prepare("SELECT COUNT(*) AS n FROM agent_policies WHERE scope='meeting'").get()?.n,0)
  }finally{store.db.close()}
})

test('上下文工具读取仅限本场资料范围，资料哈希变更会废止已授权范围',async()=>{
  const store=new Store(':memory:')
  const knowledge=new Knowledge(store,()=>false,async(_type,bytes)=>[{location:'正文',text:bytes.toString()}])
  try{
    const meeting=store.create(fields).meeting
    const context=new ContextEngine(new MeetingStateManager(store),new MeetingTools(knowledge))
    const first=await knowledge.import(meeting.id,'海风系统资料.txt',Buffer.from('海风系统已确认收入 800 万'))
    const token=knowledge.consentScope(meeting.id).token
    assert.deepEqual(context.build(meeting,[],false).materials,[])
    assert.equal(context.build(meeting,[],true).materials[0].materialId,first.id)
    await knowledge.import(meeting.id,'海风系统新材料.txt',Buffer.from('海风系统年度新增客户 16 家'))
    assert.notEqual(knowledge.consentScope(meeting.id).token,token)
    knowledge.scope(meeting.id,{mode:'library',folderIds:[],locked:false})
    assert.deepEqual(context.build(meeting,[],true).materials,[])
  }finally{knowledge.close();store.db.close()}
})

test('已回答或用户撤下的建议不会按原 ID 重开',()=>{
  const store=new Store(':memory:')
  try {
    const batch:Segment[]=[{id:'e',source:'mic',startMs:0,endMs:1000,raw:'客户收入占比为 8%',corrected:null,confidence:null,starred:false}]
    const state=mergeInsights(store.insights('unused'),{questions:[{question:'最大客户收入占比多少',status:'open',refs:['e']}]},batch)
    state.questions[0].status='answered'
    state.questions[0].feedback='answered'
    const replay=mergeInsights(state,{questions:[{id:state.questions[0].id,question:'最大客户收入占比是多少？',status:'open',refs:['e']}]},batch)
    assert.equal(replay.questions.length,1);assert.equal(replay.questions[0].status,'answered')
  }finally{store.db.close()}
})

test('任务模型路由限制能力，端点变更保留路由且不会把旧密钥发给新端点',async()=>{
  const store=new Store(':memory:')
  try{
    const router=new ModelRouter(store,async()=>({llm:{url:'https://provider.example',key:'fixture'}}))
    const profile=router.normalize({id:'',name:'测试',baseUrl:'https://provider.example',provider:'兼容接口',model:'one',
      contextWindow:16000,maxOutput:1000,timeoutMs:15000,meetingRequestLimit:4,vision:false,json:true,tools:false})
    router.save(profile);router.route('analysis',profile.id)
    assert.throws(()=>router.route('vision',profile.id),/图片/)
    assert.equal((await router.config(profile)).key,'fixture')
    const moved=router.normalize({...profile,baseUrl:'https://other.example'})
    router.save(moved)
    assert.equal(router.profileFor('analysis')?.baseUrl,'https://other.example')
    await assert.rejects(router.config(moved),/API Key/)
  }finally{store.db.close()}
})

test('官方 DeepSeek Flash 可作为截图默认模型，显式任务路由优先',()=>{
  assert.deepEqual(defaultVisionFor('https://api.deepseek.com/v1','deepseek-flash'),
    {baseUrl:'https://api.deepseek.com/v1',model:'deepseek-flash'})
  assert.equal(defaultVisionFor('https://api.deepseek.com','deepseek-v4-pro'),undefined)
  assert.equal(defaultVisionFor('https://api.deepseek.com.example','deepseek-flash'),undefined)
  const store=new Store(':memory:')
  try{
    const settings=store.getSettings()
    store.saveSettings({...settings,chatModel:'deepseek-flash',llm:{...settings.llm,baseUrl:'https://api.deepseek.com'}})
    const router=new ModelRouter(store,async()=>({}))
    assert.equal(router.destinations().vision?.model,'deepseek-flash')
    const profile=router.normalize({id:'',name:'视觉测试',baseUrl:'https://provider.example',provider:'兼容接口',model:'other-vision',
      contextWindow:16000,maxOutput:1000,timeoutMs:15000,meetingRequestLimit:4,vision:true,json:true,tools:false})
    router.save(profile);router.route('vision',profile.id)
    assert.equal(router.destinations().vision?.model,'other-vision')
  }finally{store.db.close()}
})
