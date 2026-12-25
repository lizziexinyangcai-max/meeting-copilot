import assert from 'node:assert/strict'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppEvent, MeetingFields, Segment } from '../src/shared/types.ts'
import { speakerLabels, summaryParagraphs } from '../src/shared/speakers.ts'
import { Store, emptyInsights } from '../src/main/database.ts'
import { mergeInsights, partialInsights, InsightSessions } from '../src/main/insights.ts'
import { TranslationSessions } from '../src/main/translation.ts'
import type { LlmProvider } from '../src/main/providers.ts'

const meeting:MeetingFields={title:'尽调',company:'',industry:'',type:'商业尽调',startedAt:'',location:'',
  interviewee:'',participants:'',tags:'',background:'',project:'',templateId:'commercial',privateMode:false}
const segment=(id:string, startMs:number, raw:string):Segment=>
  ({id,source:'mic',startMs,endMs:startMs+900,raw,corrected:null,confidence:null,starred:false})
const first=segment('seg1',1000,'今年签约订单1200万，收入确认有滞后。')
const later=segment('seg2',9000,'一季度确认收入300万人民币，对应已验收客户。')

test('半截 JSON 仅预览完整记录，支持引号、括号和片段时间',()=>{
  const item={title:'回款 [口径]',text:'听见了 "ARR" 与金额',refs:['seg1']}
  const input='{"topics":['+JSON.stringify(item)+', {"title":"新一段'
  const patch=partialInsights(input)
  assert.deepEqual(patch.topics,[item])
  assert.equal(patch.questions.length,0)
  assert.equal(mergeInsights(emptyInsights(),patch,[first]).topics[0].evidence[0].startMs,1000)
})

test('问题维持稳定 ID，凭新证据回答或撤下，无根据的引用被拒绝',()=>{
  const initial=mergeInsights(emptyInsights(),{topics:[
    {title:'收入确认',text:'全年签约订单 1200 万。',refs:['seg1','fake']},
    {title:'虚假引用',text:'缺乏原文。',refs:['fake']},
  ],questions:[
    {question:'一季度确认收入是多少？',reason:'需要核对签约和收入差异。',status:'open',refs:['seg1']},
    {question:'收入是否已经回款？',reason:'区分收入与现金流。',status:'open',refs:['seg1']},
  ]},[first])
  assert.equal(initial.topics.length,1)
  const [question,cash]=initial.questions
  const next=mergeInsights(initial,{topics:[{id:initial.topics[0].id,title:'收入确认',text:'一季度确认收入300万。',refs:['seg2']}],
    questions:[
      {id:question.id,question:question.question,reason:'一季度确认收入300万人民币。',status:'answered',refs:['seg2']},
      {id:cash.id,question:cash.question,reason:'只有证据才能撤下。',status:'withdrawn',refs:['missing']},
    ]},[later])
  assert.equal(next.topics[0].evidence[0].segmentId,'seg1')
  assert.equal(next.topics[0].evidence[1].segmentId,'seg2')
  assert.deepEqual(next.questions.map(q=>[q.id,q.status]),[[question.id,'answered'],[cash.id,'open']])
  assert.equal(next.questions[0].evidence[0].segmentId,'seg2')
})

test('SQLite v1 升级并可保存分析，旧时间轴数据不再载入界面',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'insight-migration-'))
  t.after(()=>rm(directory,{recursive:true,force:true}))
  const db=join(directory,'library.sqlite')
  const before=new Store(db)
  const id=before.create(meeting).meeting.id
  before.db.exec('DROP TABLE file_asr_tasks; DROP TABLE feishu_sync; DROP TABLE feishu_settings; DROP TABLE material_vision; DROP TABLE model_routes; DROP TABLE model_usage; DROP TABLE model_profiles; DROP TRIGGER agent_policy_delete; DROP TABLE agent_policies; DROP TABLE material_briefs; DROP TABLE material_scopes; DROP TABLE material_chunks; DROP TABLE material_fts; DROP TABLE materials; DROP TABLE knowledge_folders; DROP TABLE knowledge_settings; DROP TABLE live_insights; CREATE TABLE bookmarks(meeting_id TEXT, data TEXT); PRAGMA user_version=1')
  before.db.prepare('INSERT INTO bookmarks VALUES (?,?)').run(id,'旧版打点')
  before.db.close()
  const store=new Store(db)
  const state=mergeInsights(emptyInsights(),{topics:[{title:'签约',text:'1200 万',refs:['seg1']}],questions:[]},[first])
  store.saveInsights(id,{...state,processed:{seg1:'seen'}})
  assert.equal(store.detail(id).insights.topics[0].text,'1200 万')
  assert.equal(Object.hasOwn(store.detail(id),'bookmarks'),false)
  assert.equal(store.db.prepare('PRAGMA user_version').get()?.user_version,8)
  store.delete(id)
  assert.deepEqual(store.insights(id),emptyInsights())
  store.db.close()
})

test('新定稿触发实时分析，增量预览写入证据，重复事件不重复调用',async t=>{
  const store=new Store(':memory:')
  const id=store.create(meeting).meeting.id
  const events:AppEvent[]=[]
  let calls=0
  const model:LlmProvider={async complete(messages,options) {
    calls++
    assert.equal(options.json,true)
    assert.equal(options.fast,true)
    assert.match(messages[1].content,/"id":"seg1"/)
    const output={statements:[{text:'今年签约 1200 万',refs:['seg1']}],topics:[{title:'营收信息',text:'今年签约 1200 万',refs:['seg1']}],questions:[]}
    options.onDelta?.(JSON.stringify(output).split('],"questions"')[0])
    return JSON.stringify(output)
  }}
  const worker = new InsightSessions(store,event=>events.push(event),1)
  t.after(()=>{worker.disableAll();store.db.close()})
  worker.enable(id,model)
  store.appendLiveSegment(id,'test:0',first)
  worker.notify(id)
  await delay(850)
  assert.equal(calls,1)
  assert.equal(store.insights(id).topics[0].text,'今年签约 1200 万')
  assert.equal(store.insights(id).versions?.[0].statements[0].speaker,'麦克风 · 发言人未识别')
  assert(events.some(item=>item.insights?.preview?.topics.length===1))
  worker.notify(id)
  await delay(15)
  assert.equal(calls,1)
})

test('关闭实时分析会取消请求，私密会议拒绝打开云端分析',async t=>{
  const store=new Store(':memory:')
  const id=store.create(meeting).meeting.id
  store.appendLiveSegment(id,'test:0',first)
  let signal:AbortSignal|undefined
  const model:LlmProvider={complete(_messages,options){
    signal=options.signal
    return new Promise((_resolve,reject)=>signal!.addEventListener('abort',()=>reject(Error('cancelled')),{once:true}))
  }}
  const worker=new InsightSessions(store,()=>{},0)
  t.after(()=>{worker.disableAll();store.db.close()})
  worker.enable(id,model)
  await delay(800)
  worker.disable(id)
  assert(signal?.aborted)
  assert.equal(store.insights(id).topics.length,0)
  store.update(id,{privateMode:true})
  assert.throws(()=>worker.enable(id,model),/私密会议/)
})

test('说话人编号按音轨和连续连接隔离，避免把相同编号当成同一人',()=>{
  const label={id:'0',groupStartMs:0}
  const items:Segment[]=[
    {...first,speaker:label},
    {...later,speaker:label},
    {...segment('a',10000,'另一路'),speaker:label,source:'system'},
    {...segment('b',20000,'断线后'),speaker:{...label,groupStartMs:15000}},
    segment('c',30000,'未返回角色'),
  ]
  assert.deepEqual([...speakerLabels(items).values()],['发言人 1','发言人 1','发言人 2','发言人 3'])
})

test('录音只保存已满两分钟的窗口，停止后追加尾段，每条摘要可回查对应发言人',async t=>{
  const store=new Store(':memory:')
  const id=store.create(meeting).meeting.id
  const windows:number[]=[]
  const model:LlmProvider={async complete(messages){
    const {summaryWindow}=JSON.parse(messages[1].content)
    if(summaryWindow)windows.push(summaryWindow.startMs)
    const statements=summaryWindow?.transcript.map((part:{id:string;text:string})=>({text:part.text,refs:[part.id]}))??[]
    if(summaryWindow?.startMs===0){
      statements.unshift({text:'混写的句子',refs:['seg1','seg2']})
      statements.push({text:'发言人1表示，'+first.raw,refs:['seg1']},{text:'以上内容仅供参考。',refs:['seg2']})
    }
    return JSON.stringify({statements,topics:[],questions:[]})
  }}
  const worker=new InsightSessions(store,()=>{},1)
  t.after(()=>{worker.disableAll();store.db.close()})
  store.appendLiveSegment(id,'test:0',{...first,speaker:{id:'0',groupStartMs:0}})
  store.appendLiveSegment(id,'test:0',{...later,speaker:{id:'1',groupStartMs:0}})
  store.update(id,{status:'recording',durationMs:119_999})
  worker.enable(id,model)
  await delay(800)
  assert.equal(store.insights(id).versions,undefined)
  store.update(id,{durationMs:120_000})
  worker.notify(id)
  await delay(40)
  store.appendLiveSegment(id,'test:0',segment('tail',127_000,'下一段讨论客户续费。'))
  store.update(id,{durationMs:130_000})
  worker.notify(id)
  await delay(30)
  const full=store.insights(id).versions?.[0]
  assert.deepEqual(windows,[0])
  assert.equal(full?.endMs,120_000)
  assert.deepEqual(full?.statements.map(item=>[item.speaker,item.evidence[0].segmentId]),[['发言人 1','seg1'],['发言人 2','seg2']])
  store.update(id,{status:'review'})
  worker.notify(id)
  await delay(40)
  assert.deepEqual(store.detail(id).insights.versions?.map(item=>[item.startMs,item.endMs]),[[0,120_000],[120_000,130_000]])
  assert.deepEqual(windows,[0,120_000])
})

test('实时翻译只提交待译片段，校正后废弃旧译文且不覆盖原文',async t=>{
  const store=new Store(':memory:')
  const id=store.create(meeting).meeting.id
  const requests:string[][]=[]
  const model:LlmProvider={async complete(messages){
    const batch:{id:string;original:string}[]=JSON.parse(messages[1].content)
    requests.push(batch.map(item=>item.original))
    if(requests.length===1)store.editSegment(id,'english','One customer renewed.',false)
    return JSON.stringify({translations:batch.map(item=>({id:item.id,text:requests.length===1?'过期译文':'一位客户已续约。'}))})
  }}
  const worker=new TranslationSessions(store,()=>{},1)
  t.after(()=>{worker.disableAll();store.db.close()})
  store.appendLiveSegment(id,'test:0',first)
  store.appendLiveSegment(id,'test:0',segment('english',3_000,'Three customers renewed.'))
  worker.enable(id,model)
  await delay(50)
  assert.deepEqual(requests,[['Three customers renewed.'],['One customer renewed.']])
  const part=store.detail(id).segments.find(item=>item.id==='english')
  assert.equal(part?.raw,'Three customers renewed.')
  assert.deepEqual(part?.translation,{original:'One customer renewed.',text:'一位客户已续约。'})
  worker.notify(id)
  await delay(10)
  assert.equal(requests.length,2)
  worker.disable(id)
  store.update(id,{privateMode:true})
  assert.throws(()=>worker.enable(id,model),/敏感会议/)
})

test('摘要只去除重复标签和模板话，保留发言人的限定、数字和未回应事项',async()=>{
  const {summaryText}=await import('../src/shared/transcript.ts')
  const clean=(raw:string)=>summaryText(raw,'发言人 3')
  assert.equal(clean('根据逐字稿，发言人3称公司预计新增订单 1200 万，未回应实际回款。以上内容仅供参考。'),'公司预计新增订单 1200 万，未回应实际回款。')
  assert.equal(clean('作为一个AI助手，我无法核实。发言人 3：计划下月交付。'),'计划下月交付。')
  assert.equal(clean('发言人 30 称尚未验证。'),'发言人 30 称尚未验证。')
  assert.equal(clean('作为AI公司，目前无法判断交付时间。'),'作为AI公司，目前无法判断交付时间。')
  assert.equal(clean('尚未披露收入。'),'尚未披露收入。')
})


test('摘要按更正后的发言人连续合段，保留独立回听依据，换人、未知与混合发言断开',()=>{
  const labels=new Map([['a','甲'],['b','甲'],['c','乙'],['d','甲']])
  const line=(text:string,...ids:string[])=>({speaker:'发言人 3',text,
    evidence:ids.map(segmentId=>({segmentId,startMs:0,source:'mic' as const}))})
  const input=[line('发言人3表示，订单增长','a'),line('回款未披露。','a','b'),line('原因？','c'),line('待确认。','d')]
  const rows=summaryParagraphs(input,labels)
  assert.deepEqual(rows.map(row=>[row.speaker,row.text]),[['甲','订单增长。回款未披露。'],['乙','原因？'],['甲','待确认。']])
  assert.deepEqual(rows[0].evidence.map(ref=>ref.segmentId),['a','b'])
  assert.equal(input[0].evidence.length,1)
  assert.equal(summaryParagraphs([line('未识别','x'),line('未识别','y'),line('混合','a','c'),line('混合','b','c')],labels).length,4)
  labels.set('c','甲')
  assert.equal(summaryParagraphs(input,labels).length,1)
})
