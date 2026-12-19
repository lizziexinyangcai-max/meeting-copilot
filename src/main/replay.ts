import { readFile } from 'node:fs/promises'
import { setTimeout as pause } from 'node:timers/promises'
import type { BrowserWindow } from 'electron'
import type { Store } from './database.ts'

interface Fixture {
  synthetic:boolean;title:string;company:string;material:{name:string;text:string};
  rounds:{durationMs:number;turns:{startMs:number;endMs:number;speaker:string;text:string}[]}[]
}

export async function replayMeeting(window:BrowserWindow,store:Store,id:string,source:string) {
  const fixture:Fixture=JSON.parse(await readFile(source,'utf8'))
  if(fixture.synthetic!==true||!Array.isArray(fixture.rounds)||!fixture.rounds.length||fixture.rounds.length>20)throw Error('只允许重放明确标记的合成测试资料。')
  const invoke=(name:string,...args:unknown[])=>window.webContents.executeJavaScript('copilot.invoke('+[name,...args].map(value=>JSON.stringify(value)).join(',')+')')
  store.update(id,{title:fixture.title,company:fixture.company,project:fixture.company},true)
  const credentials=await invoke('settings:get')
  if(!credentials.llm.hasKey)throw Error('未能读取用于验收的默认模型凭据。')
  const file=await window.webContents.executeJavaScript('copilot.invoke("materials:import",'+JSON.stringify(id)+','+
    JSON.stringify(fixture.material.name)+',new TextEncoder().encode('+JSON.stringify(fixture.material.text)+').buffer)')
  if(file.error)throw Error(file.error)
  const destination={baseUrl:credentials.llm.baseUrl,model:credentials.chatModel||credentials.llm.model}
  const briefSources=await invoke('materials:search',id,'确认收入')
  const brief=await invoke('materials:generate',id,briefSources.slice(0,1),true,destination)
  await invoke('agent:save','meeting',id,{summary:true,questions:true,metrics:true,contradictions:true,topics:true,cadence:'manual'})
  const permit=await invoke('materials:consent',id)
  const measurements=[]
  let segmentId=0
  const total=fixture.rounds.length
  for(const [index,round] of fixture.rounds.entries()){
    for(const turn of round.turns){
      store.appendLiveSegment(id,'replay:'+index,{id:'replay-'+ ++segmentId,source:'system',raw:turn.text,startMs:turn.startMs,endMs:turn.endMs,
        corrected:null,confidence:null,starred:false,speakerName:turn.speaker})
    }
    store.update(id,{status:index===total-1?'review':'recording',durationMs:round.durationMs})
    const started=Date.now()
    const last=store.insights(id).updatedAt
    if(!index)await invoke('insights:enable',id,true,destination,permit.token)
    else await invoke('agent:analyse',id,destination,true)
    let updated=false
    for(let attempt=0;attempt<220;attempt++){
      const result=store.insights(id)
      if(result.updatedAt!==last){updated=true;break}
      const runtime=await invoke('insights:status',id)
      if(runtime.phase==='error')throw Error(runtime.message)
      await pause(200)
    }
    if(!updated)throw Error('真实模型的重放等待超时。')
    const state=store.insights(id)
    measurements.push({durationMs:round.durationMs,responseMs:Date.now()-started,
      open:state.questions.filter(item=>item.status==='open').length,answered:state.questions.filter(item=>item.status==='answered').length,
      syntheticQuestions:state.questions.map(({status,question})=>({status,question}))})
  }
  const state=store.insights(id)
  await invoke('insights:disable',id)
  const refs=[...state.questions.flatMap(item=>item.evidence),...(state.versions??[]).flatMap(version=>version.statements.flatMap(statement=>statement.evidence)),
    ...(state.findings??[]).flatMap(item=>item.evidence)]
  const ids=new Set(store.segments(id).map(item=>item.id))
  const correct=refs.filter(item=>ids.has(item.segmentId)).length
  const questions=state.questions.filter(item=>item.status==='open').map(item=>item.question.replace(/[\p{P}\s]/gu,''))
  const match=(pattern:RegExp)=>state.questions.some(item=>item.status==='answered'&&pattern.test(item.question+' '+item.reason))
  return {provider:destination.model,measurements,briefItems:brief.items.length,versions:state.versions?.length??0,findings:state.findings?.length??0,
    evidence:{valid:correct,total:refs.length},exactDuplicateRate:questions.length?(questions.length-new Set(questions).size)/questions.length:0,
    reviewedCoverage:{correctedRevenue:match(/800|收入/),customerConcentration:match(/客户|8%/)}}
}
