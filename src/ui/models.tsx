import { defaultVisionFor } from '../shared/provider-presets'
import { useEffect, useState } from 'react'
import { providers, presetFor } from '../shared/provider-catalog'
import { ProviderLinks } from './provider-settings'
import { modelTasks, type ModelProfile, type ModelTask } from '../shared/types'
import { errorText, go, Modal, type Notify } from './base'

const label:Record<ModelTask,string>={analysis:'实时分析',brief:'会前简报',translation:'实时翻译',documents:'完整纪要',chat:'AI 问答',vision:'截图分析'}
const initial:ModelProfile={id:'',name:'',provider:'',baseUrl:'https://api.deepseek.com',model:'',json:true,vision:false,tools:false,timeoutMs:60000,
  maxOutput:4096,contextWindow:64000,meetingRequestLimit:0}
type ModelCatalog={profiles:ModelProfile[];routes:Partial<Record<ModelTask,string>>}

export function Models({notify,onRefresh}:{notify:Notify;onRefresh:()=>Promise<unknown>}){
  const [catalog,setCatalog]=useState<ModelCatalog>({profiles:[],routes:{}})
  const [edit,setEdit]=useState<ModelProfile>()
  const [key,setKey]=useState('')
  const [busy,setBusy]=useState(false)
  useEffect(()=>{void go('models:get').then(setCatalog).catch(error=>notify(errorText(error),true))},[notify])
  const run=async(fn:()=>Promise<void>)=>{
    setBusy(true)
    try{await fn();setCatalog(await go('models:get'));await onRefresh()}
    catch(error){notify(errorText(error),true)}finally{setBusy(false)}
  }
  return <section className="settings-section"><h2>任务模型</h2><p>为不同任务选择 OpenAI 兼容服务或本机模型。沿用现有默认模型时可留空。</p>
    {catalog.profiles.map(profile=><div key={profile.id} className="folder-row"><div><strong>{profile.name}</strong><small>{profile.provider} · {profile.model} · {profile.baseUrl}</small></div>
      <button className="button compact" disabled={busy} onClick={()=>{setEdit(profile);setKey('')}}>编辑</button>
      <button className="button compact" disabled={busy} onClick={()=>void run(async()=>{await go('models:test',profile.id);notify('模型已返回测试响应。')})}>测试连接</button></div>)}
    <button className="button compact" onClick={()=>{setEdit(initial);setKey('')}}>添加模型</button>
    {!!catalog.profiles.length&&<div className="form-grid">{modelTasks.map(task=><label className="field" key={task}>{label[task]}
      <select disabled={busy} value={catalog.routes[task]??''} onChange={e=>void run(()=>go('models:route',task,e.target.value))}>
        <option value="">{task==='vision'?'自动使用兼容的默认模型':'使用默认模型'}</option>
        {catalog.profiles.filter(profile=>task==='vision'?profile.vision:['analysis','brief','translation'].includes(task)?profile.json:true)
          .map(profile=><option value={profile.id} key={profile.id}>{profile.name}</option>)}
      </select></label>)}</div>}
    {edit&&<Modal title="配置任务模型" wide onClose={()=>{if(!busy)setEdit(undefined)}}>
      <form onSubmit={e=>{e.preventDefault();void run(async()=>{await go('models:save',edit,key.trim()||undefined);setEdit(undefined)})}}>
        <div className="form-body">
          <label className="field">快速选择服务商<select value="" onChange={e=>{
            const p=providers.find(item=>item.id===e.target.value&&item.kind==='llm')
            if(!p)return
            setKey('');setEdit({...edit,provider:p.baseUrl?p.name:'',name:p.baseUrl?p.name:'',baseUrl:p.baseUrl,model:p.models[0]?.id??'',vision:!!defaultVisionFor(p.baseUrl,p.models[0]?.id??''),tools:false})
          }}><option value="" disabled>选择后填入服务地址与默认模型</option>
            {providers.filter(p=>p.kind==='llm').map(p=><option key={p.id} value={p.id}>{p.name} · {p.tag}</option>)}
          </select></label>
          <ProviderLinks key={edit.baseUrl} preset={presetFor('llm',edit.baseUrl)}/>
          <datalist id="task-models">{presetFor('llm',edit.baseUrl).models.map(m=><option key={m.id} value={m.id}/>)}</datalist>
          <div className="form-grid">
          {([['name','显示名称'],['provider','供应商'],['baseUrl','Base URL'],['model','Model ID']] as const).map(([field,title])=>
            <label className="field" key={field}>{title}<input required list={field==="model"?"task-models":undefined} value={edit[field]} onChange={e=>{if(field==='baseUrl')setKey('');setEdit({...edit,[field]:e.target.value,...(field==='model'?{vision:!!defaultVisionFor(edit.baseUrl,e.target.value)}:field==='baseUrl'?{vision:false}:{})})}}/></label>)}
          <label className="field">API Key<input autoComplete="off" type="password" value={key} onChange={e=>setKey(e.target.value)} placeholder="留空保留，可沿用同地址已存的文字密钥"/></label>
          {([['contextWindow','上下文窗口'],['maxOutput','最大输出 Token'],['timeoutMs','超时（毫秒）'],['meetingRequestLimit','单场调用上限（0 为不限）']] as const).map(([field,title])=>
            <label className="field" key={field}>{title}<input type="number" min={0} required value={edit[field]} onChange={e=>setEdit({...edit,[field]:Number(e.target.value)})}/></label>)}
        </div>
        <div className="inline-actions">
          {([['json','结构化输出'],['vision','图片输入'],['tools','支持工具调用']] as const).map(([field,title])=>
            <label className="check" key={field}><input type="checkbox" checked={edit[field]} onChange={e=>setEdit({...edit,[field]:e.target.checked})}/>{title}</label>)}
        </div></div>
        <footer className="modal-actions"><button type="button" className="button" disabled={busy} onClick={()=>setEdit(undefined)}>取消</button><button className="button primary" disabled={busy}>保存模型</button></footer>
      </form>
    </Modal>}
  </section>
}
