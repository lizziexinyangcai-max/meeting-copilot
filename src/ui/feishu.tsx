import { useEffect, useState } from 'react'
import type { FeishuReceipt, FeishuSettings, GeneratedDocument, Meeting } from '../shared/types'
import { errorText, go, Modal, type Notify } from './base'

export function FeishuConfiguration({notify}:{notify:Notify}){
  const [settings,setSettings]=useState<FeishuSettings>()
  const [secret,setSecret]=useState('')
  const [busy,setBusy]=useState(false)
  useEffect(()=>{void go('feishu:get').then(setSettings).catch(error=>notify(errorText(error),true))},[notify])
  if(!settings)return null
  const activity=async(action:()=>Promise<unknown>,notice:string)=>{
    setBusy(true)
    try{await action();setSecret('');notify(notice)}
    catch(error){notify(errorText(error),true)}finally{setBusy(false)}
  }
  return <section className="settings-section"><h2>飞书</h2><p>使用企业自建应用，把审阅后的纪要版本发布到指定目录。</p>
    <form onSubmit={e=>{e.preventDefault();void activity(()=>go('feishu:save',settings,secret.trim()||undefined),'已保存飞书设置。')}}>
      <label className="check"><input type="checkbox" checked={settings.enabled} onChange={e=>setSettings({...settings,enabled:e.target.checked})}/>启用飞书</label>
      <div className="form-grid">
        <label className="field">App ID<input value={settings.appId} onChange={e=>setSettings({...settings,appId:e.target.value.trim()})}/></label>
        <label className="field">App Secret<input type="password" value={secret} onChange={e=>setSecret(e.target.value)} placeholder="留空保留"/></label>
        <label className="field">目标目录 Token<input value={settings.folder} onChange={e=>setSettings({...settings,folder:e.target.value.trim()})}/></label>
      </div>
      <div className="inline-actions"><button className="button compact primary" disabled={busy}>保存设置</button>
        <button className="button compact" type="button" disabled={busy} onClick={()=>void activity(()=>go('feishu:test'),'飞书授权和目录读取通过。')}>测试已保存的连接</button></div>
    </form>
  </section>
}

export function FeishuPublish({meeting,doc,notify}:{meeting:Meeting;doc:GeneratedDocument;notify:Notify}){
  const [target,setTarget]=useState<FeishuSettings>()
  const [receipt,setReceipt]=useState<FeishuReceipt|null>(null)
  const [open,setOpen]=useState(false)
  const [busy,setBusy]=useState(false)
  useEffect(()=>{
    void go('feishu:get').then(setTarget).catch(()=>{})
    void go('feishu:status',meeting.id,doc.id).then(setReceipt).catch(()=>{})
  },[meeting.id,doc.id])
  if(!target?.enabled||meeting.privateMode)return null
  return <>
    <button className="button compact" disabled={busy||receipt?.status==='creating'} onClick={()=>{
      if(!receipt){setOpen(true);return}
      setBusy(true)
      void go('feishu:verify',meeting.id,doc.id).then(result=>{setReceipt(result);notify('已从飞书读回并核对纪要正文。')})
        .catch(error=>notify(errorText(error),true)).finally(()=>setBusy(false))
    }} title={receipt?.documentId||undefined}>
      {busy?'正在处理…':receipt?.status==='complete'?'已同步 · 核对正文':receipt?.status==='partial'?'回读核验':receipt?'请检查目标目录':'同步到飞书'}</button>
    {open&&<Modal title="确认在飞书新建文档" wide onClose={()=>{if(!busy)setOpen(false)}}>
      <div className="form-body material-preview"><p>目标目录 {target.folder} · 纪要版本 {doc.version}</p><pre>{doc.content}</pre></div>
      <footer className="modal-actions"><button className="button" disabled={busy} onClick={()=>setOpen(false)}>取消</button>
        <button className="button primary" disabled={busy} onClick={async()=>{
          setBusy(true)
          try{setReceipt(await go('feishu:publish',meeting.id,doc.id,target.folder,doc.content,true));setOpen(false);notify('已在飞书新建纪要并核对正文。')}
          catch(error){notify(errorText(error),true);setReceipt(await go('feishu:status',meeting.id,doc.id).catch(()=>null));setOpen(false)}
          finally{setBusy(false)}
        }}>确认发送并新建</button></footer>
    </Modal>}
  </>
}
