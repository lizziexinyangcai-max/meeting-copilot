import { agentFeatures, type AgentPolicy, type AgentScope, type MaterialHit, type Meeting, type Segment } from '../shared/types.ts'
import { transcriptText } from '../shared/transcript.ts'
import type { Store } from './database.ts'
import type { Knowledge } from './knowledge.ts'

const defaultPolicy:AgentPolicy={summary:true,questions:true,metrics:false,contradictions:false,topics:false,screenshot:false,cadence:'smart'}
const cadences=['smart','high','low','manual']
const normalize=(value:string)=>value.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')

export class AgentPolicies {
  constructor(private store:Store){}
  read(scope:AgentScope,key:string){
    if(scope==='meeting')this.store.get(key)
    if(!['global','project','meeting'].includes(scope)||typeof key!=='string'||key.length>240)throw Error('设置范围无效。')
    const read=(level:AgentScope,id:string)=>{
      const row=this.store.db.prepare('SELECT data FROM agent_policies WHERE scope=? AND key=?').get(level,id)
      return row?JSON.parse(String(row.data)) as Partial<AgentPolicy>:{}
    }
    const global=read('global','')
    if(scope==='global')return {own:global,effective:{...defaultPolicy,...global}}
    const project=scope==='project'?key:this.store.get(key).project
    const projectPolicy=project?read('project',project):{}
    const own=scope==='project'?projectPolicy:read('meeting',key)
    return {own,effective:{...defaultPolicy,...global,...projectPolicy,...own}}
  }
  save(scope:AgentScope,key:string,input:Partial<AgentPolicy>){
    this.read(scope,key)
    if(!input||typeof input!=='object'||(scope==='project'&&!key.trim()))throw Error('设置内容无效。')
    const config:Partial<AgentPolicy>={}
    for(const feature of agentFeatures)if(typeof input[feature]==='boolean')config[feature]=input[feature]
    if(input.cadence&&cadences.includes(input.cadence))config.cadence=input.cadence
    this.store.db.prepare('INSERT OR REPLACE INTO agent_policies VALUES(?,?,?)').run(scope,scope==='global'?'':key,JSON.stringify(config))
    return this.read(scope,key).effective
  }
}

export class MeetingStateManager {
  constructor(private store:Store){}
  get(id:string){return {meeting:this.store.get(id),transcript:this.store.segments(id),previous:this.store.insightRecord(id)}}
  projectCandidates(meeting:Meeting){
    const text=normalize([meeting.title,meeting.company,meeting.interviewee,meeting.background].join(' '))
    const matches=new Map<string,{project:string;company:string;reason:string;rank:number}>()
    for(const item of this.store.list()){
      const names=[item.project,item.company].map(normalize).filter(name=>name.length>=2)
      if(item.id===meeting.id||!item.project||!names.some(name=>text.includes(name)))continue
      const rank=Number(!!meeting.company&&normalize(meeting.company)===normalize(item.company))+Number(!!meeting.project&&item.project===meeting.project)
      if(!matches.has(item.project)||matches.get(item.project)!.rank<rank)matches.set(item.project,{project:item.project,company:item.company,
        reason:rank?'公司或项目名称一致':'会议标题或背景包含历史项目名称',rank})
    }
    return [...matches.values()].sort((a,b)=>b.rank-a.rank).slice(0,5).map(({project,company,reason})=>({project,company,reason}))
  }
}

export class MeetingTools {
  constructor(private knowledge:Knowledge){}
  searchMaterials(meeting:string,query:string):MaterialHit[]{return this.knowledge.search(meeting,query).slice(0,5)}
  noteHighlights(meeting:string){return this.knowledge.noteHighlights(meeting)}
}

export class ContextEngine {
  constructor(readonly state:MeetingStateManager,private tools:MeetingTools){}
  noteHighlights(id:string){return this.tools.noteHighlights(id)}
  build(meeting:Meeting,recent:Segment[],permitMaterial:boolean){
    const query=[meeting.project,meeting.company,...recent.slice(-5).map(part=>transcriptText(part))].join(' ')
    const terms=[...query.matchAll(/[\p{Script=Han}]{2,5}|[a-zA-Z][a-zA-Z0-9]{2,}/gu)].map(match=>match[0])
    return {
      meeting:{title:meeting.title,project:meeting.project,company:meeting.company,type:meeting.type,goal:meeting.goal},
      materials:permitMaterial?this.tools.searchMaterials(meeting.id,[...new Set(terms)].slice(0,18).join(' ')):[],
    }
  }
}

export function agentInterval(policy:AgentPolicy, fallback=20_000){
  return policy.cadence==='high'?8_000:policy.cadence==='low'?60_000:fallback
}

export function activeTranscriptFeatures(policy:AgentPolicy) {
  return policy.summary||policy.questions||policy.metrics||policy.contradictions||policy.topics
}
