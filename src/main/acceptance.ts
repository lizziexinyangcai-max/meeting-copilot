import { randomInt } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { BrowserWindow } from 'electron'
import type { DesktopApi, FeishuSettings, Settings } from '../shared/types.ts'
import type { Store } from './database.ts'
import { defaultVisionFor } from '../shared/provider-presets.ts'

export function acceptanceInvoke(window:BrowserWindow): DesktopApi['invoke'] {
  return (command,...args)=>window.webContents.executeJavaScript(
    'copilot.invoke('+[command,...args].map(value=>JSON.stringify(value)).join(',')+')')
}

export async function visionAcceptance(window:BrowserWindow,meeting:string){
  const invoke=acceptanceInvoke(window)
  const settings=await invoke('settings:get') as Settings
  const destination=settings.taskDestinations?.vision
  if(!destination||!defaultVisionFor(destination.baseUrl,destination.model)){
    throw Error('本次合成图片验收仅授权发送给已配置的官方 DeepSeek Flash。')
  }
  const value=String(randomInt(600,999))
  const title='Meeting Copilot synthetic fixture '+randomInt(100000,999999)
  const fixture=new BrowserWindow({width:960,height:580,title,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}})
  try{
    await fixture.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(
      '<!doctype html><html><head><title>'+title+'</title></head><body style="background:#fff;color:#141a21;font-family:sans-serif;padding:42px">'+
      '<h1 style="font-size:32px">SYNTHETIC VISION FIXTURE</h1><div style="font-size:44px;line-height:1.6;font-weight:700">'+
      'Active customers: '+value+'<br>Customer retention: 96.4%<br>Gross margin: 41.7%</div>'+
      '<div aria-label="bar chart" style="display:flex;align-items:end;gap:15px;height:110px">'+
      '<span style="width:85px;height:42px;background:#3266bd"></span><span style="width:85px;height:105px;background:#3b825a"></span>'+
      '<span style="width:85px;height:73px;background:#d68d25"></span></div></body></html>'))
    fixture.show()
    fixture.focus()
    let source:{id:string;name:string}|undefined
    for(let attempt=0;attempt<12&&!source;attempt++){
      await pause(250)
      source=(await invoke('screenshots:sources')).find(item=>item.id.startsWith('window:')&&item.name===title)
    }
    if(!source)throw Error('未找到独立的合成测试窗口。')
    const shot=await invoke('screenshots:take',meeting,source.id)
    const original=await invoke('materials:open',shot.id,meeting)
    const ocr=original.parts.map(part=>part.text).join(' ')
    if(!original.image||!/SYNTHETIC VISION FIXTURE/i.test(ocr)||!ocr.includes(value)||!ocr.includes('96.4')||!ocr.includes('41.7')){
      throw Error('截图或本机 OCR 未确认是预期的合成图片，已暂停模型验收。')
    }
    fixture.destroy()
    await invoke('agent:save','meeting',meeting,{screenshot:true})
    const started=Date.now()
    const result=await invoke('screenshots:analyse',meeting,shot.id,destination,true)
    if(result.model!==destination.model||![value,'96.4','41.7'].every(item=>result.text.includes(item))){
      throw Error('真实模型未正确读出合成图上的三项数据。')
    }
    const persisted=await invoke('materials:open',shot.id,meeting)
    if(persisted.vision?.text!==result.text)throw Error('模型结果未从 SQLite 正常读回。')
    await window.webContents.executeJavaScript(`(async()=>{
      const tab=[...document.querySelectorAll('.work-area button')].find(item=>item.textContent.trim()==='截图记录')
      if(!tab)throw Error('截图页面未渲染。')
      tab.click()
      for(let i=0;i<35&&!document.querySelector('.material-name');i++)await new Promise(r=>setTimeout(r,80))
      const row=document.querySelector('.material-name')
      if(!row)throw Error('截图没有出现在记录中。')
      row.click()
      for(let i=0;i<35;i++){
        const modal=document.querySelector('dialog[open]')
        if(modal?.querySelector('img')&&modal.textContent.includes('模型分析')&&modal.textContent.includes('96.4'))return true
        await new Promise(r=>setTimeout(r,80))
      }
      throw Error('截图预览未显示保存的视觉结果。')
    })()`)
    return {capture:true,ocr:true,model:result.model,factsVerified:3,persisted:true,rendered:true,responseMs:Date.now()-started}
  }finally{if(!fixture.isDestroyed())fixture.destroy()}
}

export async function feishuAcceptance(window:BrowserWindow,store:Store,meeting:string,settings:FeishuSettings){
  const invoke=acceptanceInvoke(window)
  await invoke('feishu:save',settings)
  await invoke('feishu:test')
  const marker='MC-TEST-'+randomInt(100000,999999)
  store.update(meeting,{title:'Meeting Copilot 虚构同步验收 '+marker},true)
  const doc=store.addDocument(meeting,{
    templateId:'pitch',mode:'detailed',model:'Synthetic acceptance fixture',citations:[],evidence:{},
    content:'飞书同步验收 '+marker+'\n\n本文件仅用于验证同步，所有信息均为虚构。\n- 示例公司于本季完成 17 次测试。\n- 虚构毛利率为 41.7%。',
  })
  try{
    const published=await invoke('feishu:publish',meeting,doc.id,settings.folder,doc.content,true)
    const verified=await invoke('feishu:verify',meeting,doc.id)
    const repeated=await invoke('feishu:publish',meeting,doc.id,settings.folder,doc.content,true)
    const receipt=await invoke('feishu:status',meeting,doc.id)
    if([published,verified,repeated,receipt].some(item=>item?.status!=='complete'||item.documentId!==published.documentId)){
      throw Error('飞书同步回执不一致。')
    }
    return {directoryRead:true,documentId:published.documentId,bodyVerified:true,receiptPersisted:true,noDuplicateDocument:true}
  }catch(error){
    const receipt=await invoke('feishu:status',meeting,doc.id).catch(()=>null)
    const detail=receipt?.documentId?' 已取得文档 ID '+receipt.documentId+'。':receipt?' 创建结果待确认。':''
    throw Error((error as Error).message+detail+(receipt?' 请在测试目录搜索 '+marker+'，避免重复创建。':''))
  }
}
