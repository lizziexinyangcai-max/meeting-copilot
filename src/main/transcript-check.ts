import type { WebContents } from 'electron'
import type { Store } from './database.ts'

// Called only by the isolated desktop UI test. No microphone or network access.
export async function checkTranscript(web:WebContents,store:Store,id:string){
  const append=(index:number)=>{
    const source=index%2?'mic':'system'
    store.appendLiveSegment(id,'live:'+source+':0',{
      id:'test-'+index,source,startMs:index*10000,endMs:index*10000+8000,
      raw:'测试发言 '+index+'，本轮讨论客户留存率与订单交付周期，需核对统计时间。',corrected:null,
      starred:false,confidence:null,speaker:{id:'1',groupStartMs:0},
    })
  }
  const refresh=()=>web.send('meeting-copilot:event',{kind:'changed',meetingId:id})
  const run=(action:string)=>web.executeJavaScript(`(async()=>{
    const feed=()=>document.querySelector('.transcript-scroll')
    const nearEnd=()=>feed()&&feed().scrollHeight-feed().scrollTop-feed().clientHeight<5
    const jump=()=>document.querySelector('.jump-latest')
    const tab=text=>[...document.querySelectorAll('.right-panel [role=tab]')].find(b=>b.textContent.startsWith(text)).click()
    const until=async(predicate,msg,steps=80)=>{
      for(let i=0;i<steps;i++){
        if(predicate())return
        await new Promise(resolve=>setTimeout(resolve,50))
      }
      throw Error(msg)
    }
    ${action}
  })()`)
  for(let i=0;i<60;i++)append(i)
  refresh()
  const before=await run(`
    await until(()=>feed()?.querySelectorAll('article').length===60&&nearEnd(),'未跟到最新发言')
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    if(feed().scrollTop<200)throw Error('测试内容不足')
    feed().scrollTop=130
    await until(jump,'向上回看时没有返回入口')
    return feed().scrollTop
  `)
  append(60)
  refresh()
  await run(`
    await until(()=>jump()?.textContent.includes('1 条新发言'),'新增发言数不正确')
    if(Math.abs(feed().scrollTop-${before})>1)throw Error('阅读旧发言时发生跳转')
    jump().click()
    await until(()=>nearEnd()&&!jump(),'无法返回最新发言')
  `)
  append(61)
  refresh()
  await run(`
    await until(()=>feed()?.querySelectorAll('article').length===62&&nearEnd(),'没有恢复跟随')
    const filter=document.querySelector('[aria-label=按音源筛选]')
    filter.value='mic'
    filter.dispatchEvent(new Event('change',{bubbles:true}))
    await until(()=>feed()?.querySelectorAll('article').length===31&&nearEnd(),'切换音源后未显示最新发言')
  `)
  for(const source of ['system','mic'])web.send('meeting-copilot:event',{
    kind:'activity',meetingId:id,operation:'asr:live:'+source+':0',message:'正在识别',
    delta:source==='mic'?'麦克风临时字幕。'.repeat(12):'其他音轨',
  })
  await run(`
    await until(()=>feed()?.innerText.includes('麦克风临时字幕')&&nearEnd(),'临时字幕未跟随')
    if(feed().innerText.includes('其他音轨'))throw Error('临时字幕混入其他音源')
  `)
  for(const length of [40,4,80]){
    web.send('meeting-copilot:event',{kind:'activity',meetingId:id,operation:'asr:live:mic:0',message:'正在识别',
      delta:'连续字幕'.repeat(length)})
    await run(`await until(()=>feed()?.querySelector('.partial p')?.textContent.length===${length*4}&&nearEnd(),'临时字幕连续变化时未跟随')`)
  }
  await run(`
    feed().scrollTop=0
    await until(jump,'回看状态不正确')
    tab('尽调问题')
    await until(()=>!feed(),'未离开逐字稿')
    tab('实时逐字稿')
    await until(nearEnd,'重新打开逐字稿后未跟随')
  `)
  // Intercept form submissions before React so the keyboard test never calls a provider.
  await run(`
    tab('会议问答')
    await until(()=>document.querySelector('.chat-form'),'未打开会议问答')
    const form=document.querySelector('.chat-form')
    let submitted=0
    form.addEventListener('submit',event=>{event.preventDefault();event.stopPropagation();submitted++},true)
    for(const mode of ['本场会议','通用知识']){
      const button=[...document.querySelectorAll('.right-panel button')].find(b=>b.innerText===mode)
      button.click()
      await until(()=>button.getAttribute('aria-pressed')==='true','未切换问答范围')
      const area=form.querySelector('textarea'), consent=form.querySelector('input')
      const enter=options=>area.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true,...options}))
      const before=submitted
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(area,'回款多少？')
      area.dispatchEvent(new Event('input',{bubbles:true}))
      await until(()=>area.value==='回款多少？','问题未写入')
      enter({})
      if(consent.checked||submitted!==before)throw Error('未授权时提交了问题')
      consent.click()
      await until(()=>!form.querySelector('button').disabled,'发送按钮没有启用')
      if(!enter({shiftKey:true})||!enter({isComposing:true})||!enter({keyCode:229}))throw Error('换行或输入法被拦截')
      enter({repeat:true})
      if(submitted!==before)throw Error('误触发发送')
      if(enter({})||submitted!==before+1)throw Error('回车没有单次提交')
    }
    document.querySelector('.toast button')?.click()
    tab('实时逐字稿')
    await until(nearEnd,'切回逐字稿失败')
  `)
  await run(`
    const area=document.querySelector('.notepad textarea')
    if(!area?.offsetHeight||document.querySelector('.live-summary'))throw Error('笔记未独占工作区')
    const original=area.value
    const canvas=document.createElement('canvas')
    canvas.width=420;canvas.height=100
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='#e4eee5';ctx.fillRect(0,0,420,100)
    ctx.fillStyle='#246140';ctx.font='22px sans-serif';ctx.fillText('本地笔记图片测试',30,55)
    const blob=await new Promise(resolve=>canvas.toBlob(resolve))
    const transfer=new DataTransfer()
    transfer.items.add(new File([blob],'image.png',{type:'image/png'}))
    const insert=original.indexOf('记录')
    area.focus();area.setSelectionRange(insert,insert)
    area.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:transfer}))
    const image=()=>document.querySelector('.note-picture img')
    await until(()=>image()?.naturalWidth===420,'编辑时未显示粘贴图片',500)
    const blocks=document.querySelectorAll('.note-body textarea')
    if(blocks.length!==2||blocks[0].value!==original.slice(0,insert)||blocks[1].value!==original.slice(insert))throw Error('图片插入位置错误')
    document.querySelector('.notes .switch button:last-child').click()
    await until(()=>document.querySelector('.note-preview img')?.naturalWidth===420,'预览没有图片')
    document.querySelector('.notes .switch button').click()
    await until(()=>document.querySelectorAll('.note-body textarea').length===2,'切回编辑模式失败')
  `)
  const savedNote=store.detail(id).notes
  if(!savedNote.includes('mc-note:')||savedNote.includes('data:image'))throw Error('图片引用没有持久化')
  store.saveInsights(id,{...store.insightRecord(id),versions:[0,120000].map(startMs=>({
    startMs,endMs:startMs+120000,updatedAt:new Date().toISOString(),
    statements:[{speaker:'发言人 1',text:startMs?'发言人1表示，今年签约额预计增长，未回应实际回款。':'发言人1表示，一季度交付周期从六周缩短到四周。',
      evidence:[{source:'system',startMs,segmentId:'test-'+startMs/10000}]},
      {speaker:'发言人 1',text:startMs?'去年同期签约额为 800 万元。':'目前还有两个项目在验收。',
        evidence:[{source:'system',startMs:startMs+20000,segmentId:'test-'+(startMs/10000+2)}]}]
  }))})
  refresh()
  await run(`
    document.querySelectorAll('.work-area [role=tab]')[1].click()
    await until(()=>document.querySelectorAll('.summary-version').length===2,'未分组显示摘要')
    const list=document.querySelector('.summary-versions')
    if(list.querySelector('h3')||list.innerText.includes('发言人1表示')||
      !list.querySelector('.summary-name')?.title.includes('02:00'))throw Error('摘要时间、顺序或发言人重复')
    if(list.querySelectorAll('.summary-name').length!==2||!list.innerText.includes('实际回款。去年同期')||
      !list.innerText.includes('四周。目前还有'))throw Error('未合并连续发言或错误合并不同时间段')
    const more=list.querySelector('.summary-links summary')
    more.click()
    await until(()=>list.querySelector('.insight-time')?.innerText.includes('02:20'),'合并后缺少对应回听入口')
    more.click()
    if(list.scrollHeight>130)throw Error('摘要间距过大')
  `)
  await run(`
    document.querySelector('.work-area [role=tab]').click()
    await until(()=>document.querySelector('.note-picture img')?.naturalWidth===420&&!document.querySelector('.live-summary'),'切回笔记未保留图片')
  `)
  return {follow:true,paused:true,resumed:true,sourceFilter:true,reopened:true}
}
