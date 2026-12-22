import {useState} from 'react'
import type {DictionaryEntry,Meeting} from '../shared/types'
import {entriesFor,packs,matchingPacks,termsFor} from '../shared/hotwords'
import {clock,errorText,go,Modal,type Notify} from './base'

export function TermPacks({terms,notify,refresh}:{terms:DictionaryEntry[];notify:Notify;refresh:()=>void}){
  const [query,setQuery]=useState('')
  const options=matchingPacks(query)
  const [selected,setPack]=useState('')
  const pack=options.includes(selected)?selected:options[0]
  const words=packs[pack]??[]
  const [project,setProject]=useState('')
  const [busy,setBusy]=useState(false)
  const fresh=entriesFor(words,terms,project.trim(),pack)
  const count=new Set(termsFor(terms,project.trim())).size
  return <details className="settings-section term-packs">
    <summary>内置专业词库 · {Object.keys(packs).length} 个行业词包</summary>
    <p>先预览，再添加。留空项目时对所有会议生效。启用转写时，热词会随音频发送给所选服务。</p>
    <div className="form-grid">
      <label className="field">搜索行业或术语<input type="search" placeholder="例如 NRE、光学、游戏" value={query} onChange={e=>{setQuery(e.target.value);setPack('')}}/></label>
      <label className="field">领域 · {options.length} 个匹配<select disabled={!options.length} value={pack} onChange={e=>setPack(e.target.value)}>{options.map(name=><option key={name}>{name}</option>)}</select></label>
      <label className="field">仅用于项目<input value={project} placeholder="留空为全局，项目名需一致" onChange={e=>setProject(e.target.value)}/></label>
    </div>
    <p className="term-preview">{words.length?words.join('　'):'没有匹配的词包，请更换关键词。'}</p>
    <p>当前范围已有 {count} 个热词，添加后共 {count+fresh.length} 个。豆包每次最多发送 200 个，项目词优先。</p>
    {count+fresh.length>200&&<p role="alert">超出的词可能不会参与转写，建议按项目分别添加。</p>}
    <button className="button compact" disabled={busy||!fresh.length} onClick={async()=>{
      setBusy(true)
      try{
        const add=entriesFor(words,await go('dictionary:list'),project.trim(),pack)
        if(add.length)await go('dictionary:save',add)
        notify('已添加 '+add.length+' 个热词，已有词条保持不变。');refresh()
      }catch(e){notify(errorText(e),true)}finally{setBusy(false)}
    }}>{!words.length?'暂无匹配':fresh.length?'添加 '+fresh.length+' 个新词':'均已收录'}</button>
  </details>
}

type Suggestions=Awaited<ReturnType<typeof load>>
const load=(id:string)=>go('dictionary:candidates',id)
export function Hotwords({meeting,notify}:{meeting:Meeting;notify:Notify}){
  const [result,setResult]=useState<Suggestions>()
  const [busy,setBusy]=useState(false)
  const [picked,setPicked]=useState<string[]>([])
  const project=meeting.project
  async function act(fn:()=>Promise<void>){
    setBusy(true)
    try{await fn();setResult(await load(meeting.id));setPicked([])}
    catch(e){notify(errorText(e),true)}finally{setBusy(false)}
  }
  if(meeting.privateMode)return null
  return <><button className="text-button" disabled={busy} onClick={()=>void act(async()=>{})}>候选热词</button>
    {result&&<Modal title="从逐字稿学习热词" onClose={()=>{if(!busy)setResult(undefined)}}>
      <div className="form-body">
        {result.enabled&&<section><strong>本场自动匹配 · {result.packs.join('、')||'暂无明确行业'}</strong>
          <p>下次连接时预计追加 {result.extra.length} 个内置词。豆包连续转写约每 5 分钟更新一次，不写入长期词库。</p>
          {!!result.extra.length&&<details><summary>查看本场临时热词</summary><p className="term-preview">{result.extra.join('　')}</p></details>}</section>}
        <p>本机查找最近 600 条定稿中重复出现的专业词、带引号的中文名称和英文缩写，优先使用校正后的文字。加入后会在下次转写时发送给语音服务。</p>
        {project?<label className="check"><input type="checkbox" checked={result.auto} disabled={busy} onChange={e=>{
          const checked=e.target.checked
          void act(()=>go('dictionary:auto',meeting.id,project,checked))
        }}/>为「{project}」自动学习</label>:<p className="muted">本场未关联项目，长期保存需手动加入全局词库。编辑会议信息并填写关联项目后，可开启自动学习。</p>}
        {project&&<small className="muted">开启后，转写完成时仅自动收录在至少三处出现的内置专业词，每场最多 12 个。不处理敏感会议。关闭后已收录的词可在「专业词库」删除。</small>}
        {!result.items.length&&<p className="muted">暂无重复出现的新词。已有热词和低置信度片段已跳过。</p>}
        {result.items.map(item=><label key={item.term} className="check">
          <input type="checkbox" checked={picked.includes(item.term)} onChange={e=>setPicked(e.target.checked?[...picked,item.term]:picked.filter(x=>x!==item.term))}/>
          <strong>{item.term}</strong>　{item.count} 处 · {clock(item.first)}{!item.builtin?' · 请确认拼写':''}</label>)}
      </div>
      <footer className="modal-actions"><button className="button" disabled={busy} onClick={()=>void act(async()=>{})}>刷新</button>
        <button className="button primary" disabled={busy||!picked.length} onClick={()=>void act(async()=>{
          const rows=entriesFor(picked,await go('dictionary:list'),project,'转写选词')
          if(rows.length)await go('dictionary:save',rows)
          notify('已添加 '+rows.length+' 个热词。')
        })}>加入{project?'本项目':'全局词库'} · {picked.length}</button></footer>
    </Modal>}
  </>
}
