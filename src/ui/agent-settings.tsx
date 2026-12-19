import { useEffect, useState } from 'react'
import { agentFeatures, type AgentPolicy, type AgentScope, type Meeting } from '../shared/types'
import { errorText, go, Modal, type Notify } from './base'

const labels={summary:'实时核心摘要',questions:'主动追问和信息缺口',metrics:'关键数据提取',contradictions:'矛盾检测',topics:'议题识别',screenshot:'截图分析'}
const frequencies={smart:'智能触发',high:'高频',low:'低频',manual:'仅手动'}
const implemented=agentFeatures

export function PolicyEditor({scope,id,notify,onSaved}:{scope:AgentScope;id:string;notify:Notify;onSaved?:()=>void}){
  const [policy,setPolicy]=useState<Partial<AgentPolicy>>()
  const [busy,setBusy]=useState(false)
  useEffect(()=>{
    let closed=false
    void go('agent:settings',scope,id).then(result=>{
      if(!closed)setPolicy(scope==='global'?result.effective:result.own)
    }).catch(error=>{if(!closed)notify(errorText(error),true)})
    return ()=>{closed=true}
  },[scope,id,notify])
  if(!policy)return <p className="muted">正在读取分析设置…</p>
  return <form className="policy-form" onSubmit={async e=>{
    e.preventDefault();setBusy(true)
    try{await go('agent:save',scope,id,policy);notify('已保存分析设置。');onSaved?.()}
    catch(error){notify(errorText(error),true)}finally{setBusy(false)}
  }}>
    <div className="form-grid">{implemented.map(feature=><label className="field" key={feature}>{labels[feature]}
      <select value={policy[feature]===undefined?'inherit':policy[feature]?'on':'off'}
        onChange={e=>setPolicy({...policy,[feature]:e.target.value==='inherit'?undefined:e.target.value==='on'})}>
        {scope!=='global'&&<option value="inherit">继承上一级</option>}
        <option value="on">开启</option><option value="off">关闭</option>
      </select></label>)}
      <label className="field">触发频率<select value={policy.cadence??'inherit'} onChange={e=>setPolicy({...policy,cadence:e.target.value==='inherit'?undefined:e.target.value as AgentPolicy['cadence']})}>
        {scope!=='global'&&<option value="inherit">继承上一级</option>}
        {Object.entries(frequencies).map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select></label>
    </div>
    <button className="button compact primary" disabled={busy}>保存分析设置</button>
  </form>
}

export function GlobalAgentSettings({notify}:{notify:Notify}){
  const [projects,setProjects]=useState<string[]>([])
  const [project,setProject]=useState('')
  useEffect(()=>{
    void go('meeting:list').then(list=>setProjects([...new Set(list.map(meeting=>meeting.project).filter(Boolean))])).catch(error=>notify(errorText(error),true))
  },[notify])
  return <section className="settings-section agent-settings"><h2>会议分析默认设置</h2>
    <p>分析选项按全局、项目、单场继承。开启录音时可单独同意本场的模型调用。</p>
    <PolicyEditor scope="global" id="" notify={notify}/>
    {projects.length>0&&<label className="field">项目覆盖<select value={project} onChange={e=>setProject(e.target.value)}>
      <option value="">选择项目</option>{projects.map(item=><option key={item}>{item}</option>)}
    </select></label>}
    {project&&<PolicyEditor key={project} scope="project" id={project} notify={notify}/>}
  </section>
}

export function MeetingSettingsDialog({meeting,notify,onClose}:{meeting:Meeting;notify:Notify;onClose:()=>void}){
  return <Modal title="本场分析设置" wide onClose={onClose}>
    <div className="form-body"><PolicyEditor scope="meeting" id={meeting.id} notify={notify} onSaved={onClose}/></div>
  </Modal>
}
