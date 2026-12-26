import { MeetingBudget } from './meeting-budget'
import type { Plan } from '../shared/meeting-cost'
import { useState } from 'react'
import { AudioLines, Check, ExternalLink, KeyRound, ShieldCheck, Sparkles, Wallet } from 'lucide-react'
import { providers, presetFor, portalUrl, rememberModels, type Preset, type Portal, type ServiceKind } from '../shared/provider-catalog'
import type { Settings } from '../shared/types'
import { browserEdition, windowsDesktop } from '../web/client'
import { errorText, go, type Notify } from './base'

export function ProviderLinks({preset}:{preset:Preset}){
  const [problem,setProblem]=useState('')
  return <div className="provider-links">
    {(['billing','keys','guide'] as Portal[]).map(action=>{
      if(!preset.links[action])return null
      const url=portalUrl(preset.id,action)
      const label=action==='keys'?'创建 API Key':action==='billing'?'充值与账单':preset.id==='doubao'?'开通语音服务':'使用指南'
      const Icon=action==='keys'?KeyRound:action==='billing'?Wallet:ExternalLink
      return <a key={action} href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
        title={url} className={'portal-link '+action} onClick={e=>{
          if(browserEdition)return
          e.preventDefault()
          setProblem('')
          void go('app:portal',preset.id,action).catch(()=>setProblem('打开失败，请复制官方地址到浏览器。'+url))
        }}><Icon size={15}/>{label}{action!=='guide'&&<ExternalLink size={12}/>}</a>
    })}
    {problem&&<small role="alert" className="danger-text">{problem}</small>}
  </div>
}

function ModelField({label,preset,value,change,inherit=false}:{label:string;preset:Preset;value:string;change:(value:string)=>void;inherit?:boolean}){
  const [manual,setManual]=useState(false)
  const known=preset.models.some(m=>m.id===value)
  const custom=manual||!preset.models.length||(!known&&(!inherit||!!value))
  return <div className="field"><label>{label}
    {!!preset.models.length&&<select aria-label={label} value={custom?'__manual':value} onChange={e=>{
      const hand=e.target.value==='__manual'
      setManual(hand)
      if(!hand)change(e.target.value)
    }}>
      {inherit&&<option value="">与纪要相同</option>}
      {preset.models.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}
      {preset.id!=='doubao'&&<option value="__manual">手动填写模型 ID</option>}
    </select>}
    {!preset.models.length&&<input aria-label={label} value={value} placeholder={inherit?'留空与纪要相同':'输入模型 ID'} onChange={e=>change(e.target.value)}/>}
  </label>
  {custom&&!!preset.models.length&&<input aria-label={label+' ID'} value={value} placeholder="输入模型 ID" onChange={e=>change(e.target.value)}/>}
  </div>
}

const kinds=['llm','asr'] as const
type Draft={preset:Preset;baseUrl:string;model:string;chat:string;secret:string;clear:boolean}
type TestKind='llm'|'chat'|'asr'|'asr-file'
function draftFor(settings:Settings,p:Preset):Draft{
  const same=presetFor(p.kind,settings[p.kind].baseUrl).id===p.id
  const last=rememberModels(settings)[p.id]
  return {preset:p,baseUrl:same?settings[p.kind].baseUrl:p.baseUrl,
    model:same?settings[p.kind].model:last?.model??p.models[0]?.id??'',
    chat:p.kind==='asr'?'':same?settings.chatModel:last?.chatModel??p.chatModel??'',secret:'',clear:false}
}
function initialDraft(settings:Settings,kind:ServiceKind,initial?:string){
  return draftFor(settings,providers.find(p=>p.id===initial&&p.kind===kind)??presetFor(kind,settings[kind].baseUrl))
}
function hasSaved(settings:Settings,d:Draft){
  const kind=d.preset.kind
  return (d.baseUrl===settings[kind].baseUrl&&settings[kind].hasKey)||
    (!!d.preset.baseUrl&&!!settings.savedProviders?.includes(d.preset.id))
}
const inputKey=(d:Draft)=>d.clear?'':d.secret.trim()||undefined
const testLabel:Record<TestKind,string>={llm:'纪要模型',chat:'问答模型',asr:'语音转写','asr-file':'文件标准版'}

export function ProviderSettings({settings,onSave,onBack,notify,initial}:{settings:Settings;onSave:(next:Settings)=>void;onBack?:()=>void;notify:Notify;initial?:string}){
  const [active,setActive]=useState<ServiceKind>(providers.find(p=>p.id===initial)?.kind??'llm')
  const [drafts,setDrafts]=useState(()=>({llm:initialDraft(settings,'llm',initial),asr:initialDraft(settings,'asr',initial)}))
  const [fileKey,setFileKey]=useState('')
  const [clearFile,setClearFile]=useState(false)
  const [contextHotwords,setContextHotwords]=useState(settings.contextHotwords!==false)
  const [live,setLive]=useState(settings.liveTranscribe)
  const [theme,setTheme]=useState(settings.theme)
  const [pending,setPending]=useState<TestKind|'save'>()
  const [result,setResult]=useState<{kind:TestKind;ok:boolean;message:string}>()
  const [search,setSearch]=useState('')
  const [saveError,setSaveError]=useState('')
  const frozen=!!pending||!!settings.credentialAccess
  const reset=()=>{setResult(undefined);setSaveError('')}
  const patch=(kind:ServiceKind,changes:Partial<Draft>)=>{
    setDrafts(items=>({...items,[kind]:{...items[kind],...changes}}))
    reset()
  }
  const choose=(p:Preset)=>{
    setSearch('')
    if(p.id===drafts[p.kind].preset.id)return
    if(p.kind==='asr'){setFileKey('');setClearFile(false)}
    patch(p.kind,draftFor(settings,p))
  }
  const [revision,setRevision]=useState(0)
  const applyPlan=(plan:Plan)=>{
    if(frozen)return false
    const next={...drafts}
    for(const kind of kinds){
      const p=presetFor(kind,plan[kind].baseUrl)
      const current=drafts[kind]
      const same=p.id===current.preset.id
      if(!same&&(current.secret||current.clear||(kind==='asr'&&(fileKey||clearFile))))return false
      next[kind]={...(same?current:draftFor(settings,p)),model:plan[kind].model,chat:kind==='llm'?plan.chat:''}
    }
    setSearch('');setDrafts(next);setActive('llm');setRevision(n=>n+1);reset()
    return true
  }
  const switchTo=(kind:ServiceKind)=>{setSearch('');setActive(kind);reset()}
  const fileSecret=clearFile?'':fileKey.trim()||undefined
  const test=async(kind:TestKind)=>{
    const service=kind==='chat'||kind==='llm'?'llm':'asr'
    const d=drafts[service]
    setPending(kind);reset()
    try{
      await go('settings:probe',{kind:kind==='chat'?'llm':kind,baseUrl:d.baseUrl,model:kind==='chat'?d.chat:d.model,
        key:inputKey(d),fileKey:kind==='asr-file'?fileSecret:undefined})
      setResult({kind,ok:true,message:'连接成功。测试不会保存配置。'})
    }catch(error){setResult({kind,ok:false,message:errorText(error)})}
    finally{setPending(undefined)}
  }
  const save=async()=>{
    if(frozen)return
    reset()
    for(const kind of kinds){
      const d=drafts[kind]
      if(!d.baseUrl.trim()||!d.model.trim()){setActive(kind);setSaveError('请补全服务地址与模型 ID。');return}
    }
    setPending('save')
    const {llm,asr}=drafts
    try{
      const next=await go('settings:save',{theme,contextHotwords,liveTranscribe:live,chatModel:llm.chat,
        asr:{baseUrl:asr.baseUrl,model:asr.model},llm:{baseUrl:llm.baseUrl,model:llm.model},
        asrKey:inputKey(asr),llmKey:inputKey(llm),asrFileKey:asr.preset.id==='doubao'?fileSecret:undefined})
      setDrafts({llm:initialDraft(next,'llm'),asr:initialDraft(next,'asr')})
      setFileKey('');setClearFile(false);onSave(next)
      notify('服务设置已保存。');onBack?.()
    }catch(error){setSaveError(errorText(error))}
    finally{setPending(undefined)}
  }
  const testButton=(kind:TestKind,enabled:boolean)=><button type="button" className="button compact"
    value={kind==='asr-file'?'check-file':'check-'+kind} disabled={frozen||!enabled}
    onClick={()=>void test(kind)}>{pending===kind?'正在测试…':'测试'+testLabel[kind]}</button>
  return <div className="provider-area">
    <MeetingBudget selection={{llm:drafts.llm,asr:drafts.asr,chat:drafts.llm.chat}} overrides={settings.taskDestinations} disabled={frozen} apply={applyPlan}/>
    <div className="service-switch" role="group" aria-label="服务用途">
      {kinds.map(kind=>{
        const Icon=kind==='llm'?Sparkles:AudioLines
        const d=drafts[kind]
        return <button key={kind} data-service={kind} aria-pressed={active===kind} disabled={!!pending} onClick={()=>switchTo(kind)}>
          <Icon size={18}/><strong>{kind==='llm'?'纪要与问答':'语音转写'}</strong><span>{d.preset.name}</span>
        </button>
      })}
    </div>
    {kinds.map(kind=>{
      const d=drafts[kind],p=d.preset
      const saved=hasSaved(settings,d)
      const custom=!p.baseUrl
      const term=search.trim().toLowerCase()
      const choices=providers.filter(o=>o.kind===kind&&[o.name,o.id,o.tag,o.baseUrl,...o.models.map(m=>m.label)].join(' ').toLowerCase().includes(term))
      const local=/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/i.test(d.baseUrl)
      const doubao=p.id==='doubao'
      const ready=!!d.baseUrl.trim()&&!!d.model.trim()&&(local||(!d.clear&&(saved||!!d.secret.trim())))
      const fileReady=!clearFile&&(!!settings.hasAsrFileKey||!!fileKey.trim())||ready
      return <fieldset className="provider-sheet" disabled={frozen} hidden={active!==kind} key={kind} aria-label={kind==='llm'?'文字服务配置':'转写服务配置'}>
        <div className="provider-heading"><h2>选择服务商</h2><small>费用由所选平台向你的账号收取，应用不代收。</small></div>
        <div className="provider-search">
          <input type="search" aria-label="搜索服务商或模型" placeholder={kind==='llm'?'搜索服务商或模型，如 Claude、豆包、GLM':'搜索语音服务，如 Whisper、豆包'} value={search} onChange={e=>setSearch(e.target.value)}/>
          <small>{choices.length} 项</small>
        </div>
        {!choices.length&&<p className="muted">未找到匹配项。<button type="button" className="text-button" onClick={()=>setSearch('')}>显示全部</button></p>}
        <div className="provider-options">{choices.map(option=>
          <button key={option.id} data-provider={option.id} type="button" aria-pressed={option.id===p.id} onClick={()=>choose(option)}>
            <strong>{option.name}</strong><small>{settings.savedProviders?.includes(option.id)?'已存密钥':option.tag}</small>{option.id===p.id&&<Check size={15}/>}
          </button>)}</div>
        <div className="provider-config" key={p.id}>
          <div className="provider-account">
            <h3>{custom?'兼容服务':local?'本地运行':p.name+' · '+(kind==='llm'?'纪要与问答':'语音转写')}</h3>
            <p>{p.description}</p>
            <ProviderLinks preset={p}/>
            {p.links.billing&&<small>在浏览器中登录自己的账号，按需充值并创建密钥。已有密钥可直接填写。</small>}
            {p.baseUrl&&<div className="api-destination">请求地址<code>{p.baseUrl}</code></div>}
          </div>
          <div className="provider-fields">
            {custom&&<label className="field">服务根地址<input type="url" value={d.baseUrl} placeholder="https://…/v1"
              onChange={e=>patch(kind,{baseUrl:e.target.value,secret:'',clear:false})}/></label>}
            <div key={revision} className={kind==='llm'?'provider-models':''}>
              <ModelField label={kind==='llm'?'完整纪要':doubao?'实时转写方案':'转写模型'} value={d.model} preset={p} change={model=>patch(kind,{model})}/>
              {kind==='llm'&&<ModelField label="问答与实时分析" value={d.chat} preset={p} inherit change={chat=>patch(kind,{chat})}/>}
            </div>
            <label className="field">{doubao?'实时转写 API Key':'API Key'}{local?'（可选）':''}
              <input name={kind+'-key'} type="password" autoComplete="off" spellCheck={false} value={d.secret} disabled={d.clear}
                placeholder={saved?'已保存 · 留空保留':local?'本机模型可留空':custom?'填写密钥或沿用相同地址的密钥':'粘贴此服务商的 API Key'} onChange={e=>patch(kind,{secret:e.target.value})}/></label>
            {d.secret&&<small>切换服务商会清空未保存的密钥。测试成功后请保存。</small>}
            {saved&&<label className="check"><input type="checkbox" checked={d.clear} onChange={e=>patch(kind,{clear:e.target.checked,secret:''})}/>保存时清除此服务的密钥</label>}
            {kind==='asr'&&<label className="check"><input type="checkbox" checked={contextHotwords} onChange={e=>setContextHotwords(e.target.checked)}/>自动匹配行业热词（本机分析会议主题、已纳入的会议材料和定稿，转写时仅追加内置术语）</label>}
            {kind==='asr'&&<label className="check"><input type="checkbox" checked={live} onChange={e=>setLive(e.target.checked)}/>录音时默认勾选实时转写</label>}
            <div className="probe-box">
              <small>{kind==='llm'?'每次只发送一条测试消息，可能计费。':doubao?'仅检查实时鉴权，不发送录音。':'测试发送 1 秒合成音，可能计费。'}</small>
              <div className="inline-actions">{testButton(kind,ready)}
                {kind==='llm'&&!!d.chat&&d.chat!==d.model&&testButton('chat',ready)}</div>
            </div>
            {doubao&&<div className="file-key-settings">
              <label className="field">录音文件 API Key（可选）<input name="doubao-file-key" type="password" autoComplete="off" spellCheck={false}
                disabled={clearFile} value={fileKey} placeholder={settings.hasAsrFileKey?'已保存 · 留空保留':'不填则沿用实时密钥'} onChange={e=>{setFileKey(e.target.value);reset()}}/></label>
              {settings.hasAsrFileKey&&<label className="check"><input type="checkbox" checked={clearFile}
                onChange={e=>{setClearFile(e.target.checked);setFileKey('');reset()}}/>清除文件密钥，恢复使用实时密钥</label>}
              <small>需单独开通录音文件识别 2.0 标准版。测试发送 1 秒合成音，可能计费。</small>
              {testButton('asr-file',fileReady)}
            </div>}
            {result&&active===kind&&<p role="status" className={result.ok?'probe-success':'form-error'}>{testLabel[result.kind]} · {result.message}</p>}
          </div>
        </div>
      </fieldset>
    })}
    {saveError&&<p role="alert" className="form-error">{saveError}</p>}
    <div className="settings-footer"><p><ShieldCheck size={16}/>{browserEdition?'密钥保存在本机用户专用文件。':windowsDesktop?'密钥由当前 Windows 账户加密。':'密钥由 macOS 钥匙串保护。'}按用途和地址分别保存。</p>
      <label className="check">主题<select value={theme} disabled={frozen} onChange={e=>setTheme(e.target.value as Settings['theme'])}><option value="system">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></label>
      <button className="button primary" disabled={frozen} onClick={()=>void save()}>{pending==='save'?'保存中…':onBack?'保存并返回会前检查':'保存设置'}</button></div>
    {settings.taskDestinations&&Object.keys(settings.taskDestinations).some(k=>k!=='vision')&&<p className="muted">已有单独指定的任务模型。下方「任务模型」中的选择优先于这里的默认服务。</p>}
  </div>
}
