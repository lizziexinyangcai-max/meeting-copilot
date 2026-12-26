import { percentileRows, validateSnapshot, type PublicIndex } from '../shared/aw-index'
import { bundledIndex } from '../shared/aw-snapshot'
import { useEffect, useRef, useState } from 'react'
import { Calculator, ChartNoAxesColumn, Check, ExternalLink, Layers, ListFilter, RefreshCw } from 'lucide-react'
import { audio, texts, plans, priceDate, quote, standardUsage, textRate, yuan, type Usage, type Selection, type Plan } from '../shared/meeting-cost'
import { portalUrl, type Portal } from '../shared/provider-catalog'
import type { Settings } from '../shared/types'
import { buildBoard, maxPages, expired, liveRefreshMs, type Reading, type Board } from '../shared/aa-index'
import { browserEdition } from '../web/client'
import { go, errorText } from './base'
import './meeting-budget.css'

function Source({id,action='pricing',label}:{id:string;action?:Portal;label:string}){
  const [failed,setFailed]=useState(false)
  const url=portalUrl(id,action)
  return <a href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" title={url} onClick={e=>{
    if(browserEdition)return
    e.preventDefault()
    void go('app:portal',id,action).catch(()=>setFailed(true))
  }}>{failed?'请复制链接打开 '+url:label} <ExternalLink size={11}/></a>
}

function OfficialBoard({close}:{close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [attempt,setAttempt]=useState(0)
  const [state,setState]=useState<'loading'|'unavailable'|'opened'>('loading')
  useEffect(()=>{
    const el=dialog.current!
    el.showModal()
    return ()=>el.close()
  },[])
  useEffect(()=>{
    let active=true
    setState('loading')
    if(!browserEdition)void go('app:aa-view',true).then(ok=>{
      if(active)setState(ok?'opened':'unavailable')
    }).catch(()=>{if(active)setState('unavailable')})
    const tick=window.setTimeout(()=>setAttempt(x=>x+1),liveRefreshMs)
    return ()=>{
      active=false;clearTimeout(tick)
      if(!browserEdition)void go('app:aa-view',false).catch(()=>{})
    }
  },[attempt])
  return <dialog className="aa-browser" ref={dialog} onCancel={e=>{e.preventDefault();close()}} aria-label="AA 官方榜单">
    <div className="aa-toolbar">
      <strong>artificialanalysis.ai</strong>
      <button className="button compact" onClick={()=>setAttempt(v=>v+1)}>刷新</button>
      <Source id="aa" action="guide" label="浏览器打开"/>
      <button className="button compact" onClick={close}>返回设置</button>
    </div>
    {browserEdition?<iframe key={attempt} title="Artificial Analysis 官方榜单" src={portalUrl('aa','guide')}
      referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin" allow="camera 'none'; microphone 'none'; display-capture 'none'; clipboard-read 'none'"/>:
      <div role="status">{state==='loading'?'正在连接 Artificial Analysis…':state==='unavailable'?'暂时无法连接 AA。可刷新重试，或返回设置查看本地数据。':''}</div>}
  </dialog>
}

function usePublicIndex(active:boolean){
  const [list,setList]=useState<PublicIndex>(()=>({snapshot:validateSnapshot(bundledIndex),checkedAt:0,status:'bundled'}))
  const [updating,setUpdating]=useState(false)
  const seq=useRef(0)
  const load=async(mode:'check'|'refresh')=>{
    const id=++seq.current
    setUpdating(true)
    try{
      if(mode==='check'){
        const cache=await go('settings:public-board','cache')
        if(seq.current!==id)return
        setList(cache)
      }
      const result=await go('settings:public-board',mode)
      if(seq.current===id)setList(result)
    }catch{
      if(seq.current===id)setList(previous=>({...previous,status:'offline'}))
    }finally{if(seq.current===id)setUpdating(false)}
  }
  useEffect(()=>{
    if(!active)return
    void load('check')
    const revisit=()=>{if(document.visibilityState==='visible')void load('check')}
    const timer=window.setInterval(revisit,3600000)
    document.addEventListener('visibilitychange',revisit)
    return ()=>{seq.current++;clearInterval(timer);document.removeEventListener('visibilitychange',revisit)}
  },[active])
  const message=updating?'正在检查更新…':list.status==='busy'?'会议任务结束后再更新':
    list.status==='unsaved'?'已更新，本次未能写入缓存':list.status==='offline'?'更新失败，沿用已有数据':
    list.checkedAt?'上次检查 '+new Date(list.checkedAt).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'内置数据'
  return {snapshot:list.snapshot,message,updating,refresh:()=>void load('refresh')}
}

function Leaderboard({active}:{active:boolean}){
  const [note,setNote]=useState<Reading|null|undefined>()
  const [view,setView]=useState<'local'|'public'>()
  const [imported,setImported]=useState<Board>()
  const [query,setQuery]=useState('')
  const [problem,setProblem]=useState('')
  const [loading,setLoading]=useState(false)
  const [official,setOfficial]=useState(false)
  const local=!!note&&view!=='public'
  const showPublic=!imported&&!local
  const {snapshot,message,updating,refresh}=usePublicIndex(active&&note!==undefined&&showPublic)
  useEffect(()=>{
    if(!active){setOfficial(false);return}
    let valid=true
    const read=async()=>{
      const next=await go('settings:board').catch(()=>null)
      if(valid)setNote(old=>next??old??null)
    }
    void read()
    const update=()=>{if(document.visibilityState==='visible')void read()}
    const timer=window.setInterval(update,3600000)
    document.addEventListener('visibilitychange',update)
    return ()=>{valid=false;clearInterval(timer);document.removeEventListener('visibilitychange',update)}
  },[active])
  const importBoard=async(files:File[])=>{
    if(!files.length||loading)return
    setLoading(true);setProblem('')
    try{
      if(files.length>maxPages||files.some(f=>f.size>4_000_000)||files.reduce((s,f)=>s+f.size,0)>12_000_000)
        throw Error('请选择最多 15 个 JSON 文件，每页不超过 4 MB，总计不超过 12 MB。')
      const pages=await Promise.all(files.map(async f=>JSON.parse(await f.text())))
      setImported(buildBoard(pages));setQuery('')
    }catch(error){setProblem(error instanceof SyntaxError?'请选择 AA 原始 JSON 响应文件。':errorText(error))}
    finally{setLoading(false)}
  }
  if(!active)return null
  const data=imported??(local?note:null)
  const list=data?.rows??percentileRows(snapshot)
  const rows=list.filter(r=>(r.name+' '+r.creator).toLowerCase().includes(query.trim().toLowerCase()))
  const metric=showPublic?'百分位':'智能指数'
  const date=snapshot.generatedAt.slice(0,10)
  return <div className="aa-panel" data-board={imported?'imported':local?'local':'public'}>
    {note&&!imported&&<div className="budget-actions aa-switch">
      <button type="button" data-board-choice="local" aria-pressed={local} onClick={()=>{setView('local');setQuery('')}}>本地选摘</button>
      <button type="button" data-board-choice="public" aria-pressed={showPublic} onClick={()=>{setView('public');setQuery('')}}>公开百分位</button>
    </div>}
    <div className="budget-heading">
      <div><strong>{data?'Artificial Analysis · 智能指数 v'+data.version:'AA 智能指数 · 模型百分位'}</strong>
        {showPublic?<small role="status" data-refresh-state={updating?'loading':'idle'}>榜单日期 {date} · {message}{expired(date)?' · 数据已超过一周':''}</small>:
          <small>{imported?'本机导入 · 未验证来源':'本地选摘 · '+note?.checked+' 核对'+(note&&expired(note.checked)?' · 超过一周未核对':'')}</small>}
      </div>
      <div className="aa-actions">
        {imported&&<button className="text-button" onClick={()=>{setImported(undefined);setQuery('')}}>退出导入预览</button>}
        {note&&local&&!imported&&<a href={note.source} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
          onClick={e=>{if(!browserEdition){e.preventDefault();void go('app:aa-origin').catch(()=>setProblem('打开失败，请复制来源链接。'))}}}>查看出处 <ExternalLink size={11}/></a>}
        {showPublic&&<button className="button compact" data-refresh-board disabled={updating} onClick={refresh}><RefreshCw size={13}/>检查更新</button>}
        <button className="button compact" data-aa-open onClick={()=>setOfficial(true)}>AA 完整榜单</button>
      </div>
    </div>
    {official&&<OfficialBoard close={()=>setOfficial(false)}/>}
    {showPublic&&<p className="aw-caption">按 ArtificialWatch 收录的模型比较，取每款模型在 AA 的最佳评测版本。百分位越高，相对排名越靠前。100 表示本组领先，不代表 AA 原分为 100。</p>}
    <div className="budget-heading aa-filter">
      <span>{query.trim()?'匹配 '+rows.length+' / ':''}{list.length} 款模型 · {showPublic?'组内排名':imported?'按导入数据排序':'仅在选摘内排序'} · 同分并列</span>
      <input type="search" placeholder="搜索模型或厂商" aria-label="搜索模型或厂商" value={query} onChange={e=>setQuery(e.target.value)}/>
    </div>
    <div className="aa-list" key={(showPublic?'public':imported?'import':'local')+query} aria-label={metric+'排名'}>
      <div className="aa-columns"><span>排名</span><span>模型</span><span>厂商</span><span/><span>{metric}</span></div>
      {rows.map((r,i)=><div key={i} className="aa-row">
        <span>{r.rank}</span><strong>{r.name}</strong><span>{r.creator}</span>
        <meter min="0" max="100" value={r.score} aria-label={r.name+' '+metric}/><b>{showPublic?r.score.toFixed(1):r.score}</b>
      </div>)}
      {!rows.length&&<p>当前列表没有匹配项，试试厂商名称。</p>}
    </div>
    {showPublic?<p className="aw-attribution">
      <Source id="aw" action="source" label="ArtificialWatch Bench Index"/> · {date} · ArtificialWatch · <Source id="aw" action="guide" label="CC BY 4.0"/>。仅选取 AA 百分位并排序，AA 数据截至 {snapshot.asOf.slice(0,10)}（UTC）。每 24 小时自动检查，仅下载公开数据。
    </p>:<p>数据来源 <Source id="aa" action="source" label="Artificial Analysis"/>。推理档位会影响得分，智能指数不能衡量转写准确率。</p>}
    <details className="aa-import"><summary>导入已有的 AA 数据</summary>
      <p>一次选择同一版本的全部 API 响应页（JSON），仅在本机解析，不上传。</p>
      <input type="file" aria-label="导入 AA 数据页" multiple accept=".json,application/json" disabled={loading} onChange={e=>{
        void importBoard(Array.from(e.target.files??[]));e.target.value=''
      }}/>
    </details>
    {problem&&<div role="alert" className="form-error">{problem}</div>}
  </div>
}

function Prices({usage}:{usage:Usage}){
  const [voice,setVoice]=useState(false)
  return <>
    <div className="budget-heading">
      <div className="budget-actions">{['文字模型','语音转写'].map((title,i)=><button key={title} aria-pressed={voice===!!i} onClick={()=>setVoice(!!i)}>{title}</button>)}</div>
      <p>{voice?'每路音频 · 小时价或包月价':'每百万 Token · 输入 / 输出'} · 原有平台 {priceDate}，新增平台 2026-12-26</p>
    </div>
    <div className="price-list">{(voice?audio:texts).map(r=>{
      const sign=r.usd?'$':'¥'
      const rates='input' in r?textRate(r,usage.offPeak):undefined
      const price=rates?sign+rates.input+' / '+sign+rates.output:'monthly' in r&&r.monthly?'¥'+r.monthly+' / 并发 / 月':'hour' in r?'约 '+sign+r.hour+' / 小时':'待核价'
      return <div key={r.provider+r.model}>
        <div><strong>{r.name}</strong><small>{r.model}</small></div>
        <div><b>{price}</b><small><Source id={r.provider} label="官方定价"/></small></div>
        <div><strong>{r.use}</strong><small>{r.benefit}。{r.limit}。</small></div>
      </div>
    })}</div>
    <p>{voice?'豆包按后付费计算。会后另用录音文件识别 2.0 标准版约 ¥0.80 / 音频小时，未计入实时成本。自定义及待核价项目请查服务商报价。':
      'DeepSeek 按'+(usage.offPeak?'空闲':'高峰')+'时段，千问按北京首档非思考计价。Ollama 适合本地处理，速度取决于硬件，电费与自定义服务费用需自估。'}</p>
  </>
}
const tabs=[
  {id:'plans',label:'推荐组合',Icon:Layers},{id:'prices',label:'价格与选型',Icon:ListFilter},
  {id:'usage',label:'调整用量',Icon:Calculator},{id:'aa',label:'AA 榜单',Icon:ChartNoAxesColumn},
]
const nameOf=(id:string)=>[...audio,...texts].find(r=>r.model===id)?.name??id
function matches(a:Selection,b:Plan){
  return a.asr.baseUrl===b.asr.baseUrl&&a.asr.model===b.asr.model&&a.llm.baseUrl===b.llm.baseUrl&&a.llm.model===b.llm.model&&(a.chat||a.llm.model)===b.chat
}
export function MeetingBudget({selection,overrides,disabled,apply}:{selection:Selection;overrides:Settings['taskDestinations'];disabled:boolean;apply:(p:Plan)=>boolean}){
  const [panel,setPanel]=useState('')
  const [usage,setUsage]=useState(standardUsage)
  const [notice,setNotice]=useState('')
  const [rate,setRate]=useState(String(usage.exchange))
  const patch=(value:Partial<Usage>)=>setUsage(prev=>({...prev,...value}))
  const cost=quote(selection,usage,overrides)
  const validRate=Number(rate)>0&&Number(rate)<=100
  const current=plans.find(p=>matches(selection,p))
  const custom=[overrides?.analysis&&'分析用 '+overrides.analysis.model,overrides?.chat&&'问答用 '+overrides.chat.model,overrides?.documents&&'纪要用 '+overrides.documents.model].filter(Boolean).join('，')
  const fees=[['转写',cost.asr],['实时分析',cost.analysis],['问答',cost.questions],['纪要',cost.minutes]] as const
  return <section className="meeting-budget" aria-label="会议费用估算">
    <div className="budget-bar">
      <div className="budget-amount"><span>1 小时预算{current?' · '+current.title:''}</span><strong>{yuan(cost.total)}</strong></div>
      <div className="budget-items">{fees.map(([name,c])=>
        <span key={name}>{name}<b>{yuan(c)}</b></span>)}</div>
      <div className="budget-actions">{tabs.map(({id,label,Icon})=><button key={id} data-budget={id} aria-expanded={panel===id} onClick={()=>{setPanel(panel===id?'':id);setNotice('')}}><Icon size={14}/>{label}</button>)}</div>
    </div>
    <p className="budget-summary">{['不计转写','单路音频','双路音频'][usage.tracks]} · {usage.calls} 次分析 · {usage.questions} 次问答 · {usage.minutes?1:0} 份纪要 · 示例用量，实际以账单为准。{custom&&'已按任务设置计价，'+custom+'。选择组合后仍优先使用这些模型。'}{cost.total===undefined&&' 包月、本机或未知单价无法直接合计。'}</p>
    <div hidden={!panel} className={panel?'budget-details':''}>
      {panel==='plans'&&<>
        <div className="plan-grid">{plans.map(p=>{
          const selected=current===p
          return <button type="button" key={p.id} data-plan={p.id} className="cost-plan" aria-pressed={selected} disabled={disabled} onClick={()=>{
            setNotice(apply(p)?'已填入「'+p.title+'」。请在下方核对两项服务及密钥，保存后生效。':'切换平台会丢失未保存的密钥修改。请先保存或撤销修改。')
          }}>
            <span className="plan-title"><strong>{p.title}</strong><b>{yuan(quote(p,usage,overrides).total)}</b></span>
            <span>{p.purpose}</span>
            <span className="plan-line">转写 <b>{nameOf(p.asr.model)}</b></span>
            <span className="plan-line">会中 <b>{nameOf(p.chat)}</b></span>
            <span className="plan-line">纪要 <b>{nameOf(p.llm.model)}</b></span>
            <span className="plan-select">{selected?<><Check size={14}/>当前选择</>:'选用组合 →'}</span>
          </button>
        })}</div>
        <p role="status">{notice||'按相同用量比较。点选只填入默认模型，不开通服务、不调用 API，也不会更改录音或上传权限。'}</p>
      </>}
      {panel==='prices'&&<Prices usage={usage}/>}
      {panel==='usage'&&<>
        <div className="budget-controls">
          <label>转写音频<select value={usage.tracks} onChange={e=>patch({tracks:Number(e.target.value)})}>
            <option value={0}>不计转写</option><option value={1}>单路 · 60 分钟</option><option value={2}>双路 · 120 分钟</option></select></label>
          <label>实时分析<select value={usage.calls} onChange={e=>patch({calls:Number(e.target.value)})}>
            <option value={0}>不计分析</option><option value={60}>低频 · 60 次</option><option value={180}>常规 · 180 次</option><option value={450}>高频 · 450 次</option></select></label>
          <label>会中问答<select value={usage.questions} onChange={e=>patch({questions:Number(e.target.value)})}>
            {[0,3,5,10,20].map(n=><option key={n} value={n}>{n} 次</option>)}</select></label>
          <label>完整纪要<select value={Number(usage.minutes)} onChange={e=>patch({minutes:e.target.value==='1'})}><option value={1}>生成 1 份</option><option value={0}>不计纪要</option></select></label>
          <label>DeepSeek 费率<select value={Number(usage.offPeak)} onChange={e=>patch({offPeak:e.target.value==='1'})}><option value={0}>高峰</option><option value={1}>空闲 · 半价</option></select></label>
          <label>1 美元折合人民币<input type="number" min="0.01" max="100" step="0.01" value={rate} aria-invalid={!validRate} onBlur={()=>setRate(String(usage.exchange))} onChange={e=>{
            const v=e.target.value;setRate(v);if(Number(v)>0&&Number(v)<=100)patch({exchange:Number(v)})
          }}/></label>
        </div>
        {!validRate&&<p role="alert">请输入大于 0 且不超过 100 的汇率，当前仍按 {usage.exchange} 估算。</p>}
        <p>只调整本页估算。按持续发言计算，分析间隔约 60 / 20 / 8 秒。每次输入 / 输出假设为分析 2,000 / 250、问答 4,000 / 500、纪要 18,000 / 2,000 Token。</p>
        <p>按参考价、缓存未命中和示例汇率换算。合计用原值计算后取整到分。额外推理、缓存写入、翻译、图片、重试和套餐优惠另计。</p>
        <button className="text-button" onClick={()=>{setUsage(standardUsage);setRate(String(standardUsage.exchange))}}>恢复示例用量</button>
      </>}
      <Leaderboard active={panel==='aa'}/>
    </div>
  </section>
}
