import { useEffect, useRef, useState } from 'react'
import { ArrowRight, AudioLines, Check, ChevronLeft, ChevronRight, Copy, HardDrive, LockKeyhole, Mic, MonitorSpeaker, RefreshCw, Sparkles, Upload } from 'lucide-react'
import { presetFor, providers } from '../shared/provider-catalog'
import type { Settings } from '../shared/types'
import { accessLabels, serviceState, storageStatus, supportReport, type DeviceCheck, type Scenario } from '../shared/readiness'
import { go } from './base'
import { windowsDesktop } from '../web/client'

const modes=[
  {id:'mic',Icon:Mic,name:'线下面谈',hint:'用麦克风记录现场声音'},
  {id:'both',Icon:MonitorSpeaker,name:'线上会议',hint:'自己和对方分轨录制'},
  {id:'import',Icon:Upload,name:'已有录音',hint:'导入文件，随时补转文字'},
] as const

export function DevicePanel({scenario='both'}:{scenario?:Scenario}){
  const [data,setData]=useState<DeviceCheck>()
  const [pending,setPending]=useState(false)
  const [failed,setFailed]=useState(false)
  const [copy,setCopy]=useState('')
  const seq=useRef(0)
  const refresh=async()=>{
    const request=++seq.current
    setPending(true);setCopy('')
    try{
      const next=await go('app:check')
      if(request===seq.current){setData(next);setFailed(false)}
    }catch{if(request===seq.current){setData(undefined);setFailed(true)}}
    finally{if(request===seq.current)setPending(false)}
  }
  useEffect(()=>{
    void refresh()
    const focus=()=>void refresh()
    window.addEventListener('focus',focus)
    return ()=>{seq.current++;window.removeEventListener('focus',focus)}
  },[])
  const [linkError,setLinkError]=useState(false)
  const permission=(kind:'mic'|'screen')=>{
    const Icon=kind==='mic'?Mic:MonitorSpeaker
    if(windowsDesktop&&kind==='screen')return <div className="device-row">
      <Icon size={17}/><span>系统声音</span><span className="check-status">默认播放设备</span>
      <button className="text-button" onClick={()=>void go('app:privacy','system').catch(()=>setLinkError(true))}>声音设置<ChevronRight size={13}/></button>
    </div>
    const state=data?.[kind]??'unknown'
    return <div className="device-row">
      <Icon size={17}/><span>{kind==='mic'?'麦克风':'屏幕与系统音频录制'}</span>
      <span className={'check-status '+(state==='granted'?'good':state==='denied'||state==='restricted'?'caution':'')}>{accessLabels[state]}</span>
      <button className="text-button" onClick={()=>{setLinkError(false);void go('app:privacy',kind==='mic'?'mic':'system').catch(()=>setLinkError(true))}}>系统设置<ChevronRight size={13}/></button>
    </div>
  }
  const storage=data&&storageStatus(data)
  return <section className="device-panel" aria-label="本机检查">
    <div className="check-heading"><h2>本机检查</h2>
      <button className="text-button" disabled={pending} onClick={()=>void refresh()}><RefreshCw size={13}/>{pending?'检查中':'重新检查'}</button>
    </div>
    {failed&&<p className="muted" role="alert">未能读取设备状态。可重试或直接创建会议。</p>}
    {data&&<>
      {scenario!=='import'&&permission('mic')}
      {scenario==='both'&&permission('screen')}
      <div className="device-row"><HardDrive size={17}/><span>录音存储</span>
        <span className={'check-status '+(storage==='可用'?'good':'caution')}>{storage}{data.available!==null&&' · 剩余 '+(data.available/1024**3).toFixed(1)+' GB'}</span>
      </div>
      <div className="device-row"><AudioLines size={17}/><span>本机音色识别</span>
        <span className={'check-status '+(data.voiceModel?'good':'')}>{data.voiceModel?'模型已安装':'未安装 · 可选'}</span>
      </div>
      {scenario==='both'&&!windowsDesktop&&!data.audioHelper&&<p className="setup-warning">系统音频组件不可用。请从完整的 macOS 应用启动，或先用麦克风录音。</p>}
      {linkError&&<p role="alert" className="setup-warning">{windowsDesktop?'请打开 Windows 设置，搜索麦克风隐私或声音设置。':'请手动打开「系统设置 → 隐私与安全性」。'}</p>}
      <div className="device-foot">
        <p>{scenario==='import'?'导入文件无需麦克风和录屏权限。':windowsDesktop?(scenario==='both'?'请将会议软件的扬声器设为系统默认输出，试录后回听两条音轨。':'请在麦克风隐私设置里允许桌面应用使用麦克风。'):scenario==='both'?'屏幕权限仅供参考。请在开会前试录并回听两条音轨。':'首次录音时按系统提示允许麦克风访问。'}{scenario!=='import'&&' 修改权限后可能需要重新打开应用。'}</p>
        <details className="local-report" onToggle={()=>setCopy('')}><summary>查看诊断信息</summary>
          <p>只复制下方内容。提交问题前请自行审阅，应用不会自动发送。</p>
          <pre>{supportReport(data)}</pre>
          <button className="button compact" onClick={async()=>{
            try{await navigator.clipboard.writeText(supportReport(data));setCopy('已复制')}
            catch{setCopy('请选中上方内容手动复制')}
          }}><Copy size={14}/>复制诊断信息</button> <small role="status">{copy}</small>
        </details>
      </div>
    </>}
  </section>
}

export function Setup({first,settings,onCreate,onConfigure,onBack,initial}:{
  initial?:{scenario:Scenario;privateMode:boolean};first:boolean;settings:Settings|null;onCreate:(mode:Scenario,privateMode:boolean)=>void;onConfigure:(scenario:Scenario,privateMode:boolean,initial?:string)=>void;onBack:()=>void
}){
  const [scenario,setScenario]=useState<Scenario>(()=>initial?.scenario??(localStorage.getItem('last-capture-mode')==='both'?'both':'mic'))
  const [privateMode,setPrivate]=useState(initial?.privateMode??false)
  return <section className="library setup-library" aria-label="会前检查"><div className="setup-content">
    {!first&&<button className="text-button setup-back" onClick={onBack}><ChevronLeft size={15}/>全部会议</button>}
    <header className="setup-header">
      <h1>{first?'准备第一场会议':'会前检查'}</h1>
      <p>录音和笔记保存在本机。无需账号或密钥，即可开始记录。</p>
    </header>
    <div className="scenario-grid" role="group" aria-label="选择会议场景">
      {modes.map(({id,name,Icon,hint})=><button key={id} className="scenario" aria-pressed={scenario===id} onClick={()=>setScenario(id)}>
        <span className="scenario-top"><Icon size={22}/>{scenario===id&&<Check size={16}/>}</span>
        <strong>{name}</strong><small>{hint}</small>
      </button>)}
    </div>
    <div className="setup-body">
      <DevicePanel scenario={scenario}/>
      <section className="service-panel">
        <div className="check-heading"><h2>智能服务</h2><small>可选</small></div>
        <div className="device-row"><AudioLines size={17}/><span>{scenario==='import'?'录音转写':'实时转写'}</span><span className="check-status">{serviceState(settings,'asr',scenario)}</span></div>
        <div className="device-row"><Sparkles size={17}/><span>纪要与问答</span><span className="check-status">{serviceState(settings,'llm',scenario)}</span></div>
        <label className="start-provider">选择 AI 服务商
          <select aria-label="选择 AI 服务商" value="" onChange={e=>{if(e.target.value)onConfigure(scenario,privateMode,e.target.value)}}>
            <option disabled value="">{settings?presetFor('llm',settings.llm.baseUrl).name+' · 当前默认':'选择服务商'}</option>
            {providers.filter(p=>p.kind==='llm').map(p=><option key={p.id} value={p.id}>{p.name} · {p.tag}</option>)}
          </select>
        </label>
        <p>{privateMode?'本场已禁用外部转写和 AI。设置将用于其他会议。':'可分别配置文字与语音服务，使用自己的账号付费。选好后再测试和保存。'}</p>
        <button className="text-button" onClick={()=>onConfigure(scenario,privateMode,scenario==='import'&&settings?presetFor('asr',settings.asr.baseUrl).id:undefined)}>配置与测试服务<ArrowRight size={14}/></button>
      </section>
    </div>
    <footer className="setup-footer">
      <label><input type="checkbox" checked={privateMode} onChange={e=>setPrivate(e.target.checked)}/><span><strong>敏感会议</strong><small>本场禁用外部转写和 AI</small></span></label>
      <button className="button primary setup-next" onClick={()=>onCreate(scenario,privateMode)}>{privateMode?<LockKeyhole size={15}/>:null}填写会议信息<ArrowRight size={15}/></button>
    </footer>
  </div></section>
}
