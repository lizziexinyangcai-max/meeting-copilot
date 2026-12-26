import { captureTestWindow } from './smoke-capture.ts'
import type { WebContents } from 'electron'
import type { Store } from './database.ts'
import { Knowledge } from './knowledge.ts'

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
    // Trigger a resize in the same frame as scrolling up, before scroll fires.
    await new Promise(resolve=>requestAnimationFrame(()=>{
      feed().style.paddingBottom='19px'
      feed().scrollTop=130
      resolve()
    }))
    await until(jump,'向上回看时没有返回入口')
    if(Math.abs(feed().scrollTop-130)>1)throw Error('布局变化覆盖了用户回看位置')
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
    document.querySelector('.notes .switch button:nth-child(2)').click()
    await until(()=>document.querySelector('.notepad textarea'),'Markdown 模式无法打开')
    let area=document.querySelector('.notepad textarea')
    if(!area?.offsetHeight||document.querySelector('.live-summary'))throw Error('笔记未独占工作区')
    const original=area.value
    const tool=label=>document.querySelector('.format-bar [aria-label="'+label+'"]').click()
    const key=(key,opts={})=>area.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...opts}))
    const expect=(value,label)=>{if(area.value!==value)throw Error(label+' '+JSON.stringify(area.value))}
    area.focus();area.select()
    document.execCommand('delete')
    tool('无序列表')
    expect('- ','写入多余文字')
    if(!key('Tab',{isComposing:true})||!key('Enter',{keyCode:229}))throw Error('输入法被拦截')
    document.execCommand('insertText',false,'收入')
    key('Enter')
    key('Tab')
    document.execCommand('insertText',false,'复购')
    expect('- 收入\\n  - 复购','列表分层或光标偏移')
    key('Tab',{shiftKey:true})
    expect('- 收入\\n- 复购','退级失败')
    key('Enter');key('Enter')
    expect('- 收入\\n- 复购\\n','空行未退出列表')
    tool('待办')
    document.execCommand('insertText',false,'回访')
    key('Enter',{ctrlKey:true})
    expect('- 收入\\n- 复购\\n- [x] 回访','待办未勾选')
    area.select();tool('有序列表')
    expect('1. 收入\\n2. 复购\\n3. 回访','多行列表失败')
    document.execCommand('undo')
    expect('- 收入\\n- 复购\\n- [x] 回访','列表撤销失败')
    area.setSelectionRange(3,3)
    const switchMode=mode=>document.querySelector('.notes .switch button:nth-child('+(mode==='first'?2:3)+')').click()
    switchMode('last')
    await until(()=>document.querySelector('.note-preview input[type="checkbox"]')?.checked,'未预览待办')
    document.querySelector('.note-preview input[type="checkbox"]').click()
    await until(()=>!document.querySelector('.note-preview input[type="checkbox"]').checked,'无法在预览勾选待办')
    switchMode('first')
    await until(()=>document.querySelector('.notepad textarea')?.selectionStart===3,'编辑位置没有恢复')
    const restored=document.querySelector('.notepad textarea')
    if(!restored.value.endsWith('- [ ] 回访'))throw Error('预览勾选后原文错误')
    restored.select();document.execCommand('insertText',false,original)
    area=restored
    area.setSelectionRange(original.length,original.length)
    tool('加粗');document.execCommand('insertText',false,'重点内容')
    expect(original+'**重点内容**','行内格式光标不正确')
    area.select();document.execCommand('insertText',false,original)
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
    const size=document.querySelector('.note-picture-tools select')
    const grip=document.querySelector('.note-grip')
    size.value='50';size.dispatchEvent(new Event('change',{bubbles:true}))
    const ratio=()=>image().width/image().closest('figure').clientWidth
    await until(()=>Math.abs(ratio()-.5)<.01,'图片调整宽度失败')
    grip.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}))
    await until(()=>Math.abs(ratio()-.55)<.01,'图片键盘调整失败')
    grip.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))
    await until(()=>size.value==='','无法恢复原始图片尺寸')
    size.value='75';size.dispatchEvent(new Event('change',{bubbles:true}))
    await until(()=>Math.abs(ratio()-.75)<.01,'图片未调整为 75%')
    document.querySelector('.notes .switch button:last-child').click()
    await until(()=>document.querySelector('.note-preview img')?.naturalWidth===420,'预览没有图片')
    if(Math.abs(ratio()-.75)>.01||document.querySelector('.note-grip'))throw Error('预览尺寸或编辑工具错误')
    document.querySelector('.notes .switch button:nth-child(2)').click()
    await until(()=>document.querySelectorAll('.note-body textarea').length===2,'切回编辑模式失败')
  `)
  const savedNote=store.detail(id).notes
  if(!savedNote.includes('?width=75)')||!savedNote.includes('mc-note:')||savedNote.includes('data:image'))throw Error('图片引用没有持久化')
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
  // Use an image of the isolated test window only. No system screen capture permission.
  const library=new Knowledge(store,()=>false)
  try{
    const bytes=(await captureTestWindow(web, {x:0,y:0,width:230,height:65})).toPNG()
    await library.import(id,'会议截图验收.png',bytes,'会议截图')
  }finally{library.close()}
  await run(`
    const button=label=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===label)
    const area=document.querySelectorAll('.note-body textarea')[1]
    const before=area.value
    area.focus();area.setSelectionRange(2,2)
    button('截图记录').click()
    await until(()=>document.querySelector('.document-pane .material-name'),'未找到截图记录')
    document.querySelector('.document-pane .material-name').click()
    await until(()=>button('插入笔记'),'未显示截图插入按钮')
    button('插入笔记').click()
    await until(()=>document.querySelectorAll('.note-picture img').length===2,'无法插入会议截图')
    const blocks=document.querySelectorAll('.note-body textarea')
    if(blocks[1].value!==before.slice(0,2)||blocks[2].value!==before.slice(2))throw Error('截图没有插入原光标位置 '+[...blocks].map(b=>b.value.length).join('/')+' 原行 '+before.length)
    document.querySelectorAll('.note-remove')[1].click()
    await until(()=>document.querySelectorAll('.note-picture img').length===1,'移出截图失败')
    if(document.querySelectorAll('.note-body textarea')[1].value!==before)throw Error('移出截图破坏笔记正文')
  `)
  const point=await run(`
    const grip=document.querySelector('.note-grip')
    grip.scrollIntoView({block:'center'})
    const r=grip.getBoundingClientRect()
    return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}
  `)
  web.sendInputEvent({type:'mouseMove',...point})
  web.sendInputEvent({type:'mouseDown',...point,button:'left',clickCount:1})
  web.sendInputEvent({type:'mouseMove',x:point.x-60,y:point.y,modifiers:['leftbuttondown']})
  web.sendInputEvent({type:'mouseUp',x:point.x-60,y:point.y,button:'left',clickCount:1})
  await run(`
    const width=()=>Number(document.querySelector('.note-picture-tools select').value)
    await until(()=>width()>0&&width()<75,'图片拖动缩放失败')
    await until(()=>document.querySelector('.notes .work-title').innerText.includes('已保存到本机'),'调整后的笔记未保存')
  `)
  if(!store.detail(id).notes.match(/\?width=\d+\)/)||store.detail(id).notes.includes('?width=75)'))throw Error('图片拖动宽度没有保存')
  await run(`
    const currentWidth=document.querySelector('.note-picture-tools select').value
    const value=[...document.querySelectorAll('.note-body textarea')].map(el=>el.value).join('')
    document.querySelector('[aria-label="返回历史会议"]').click()
    await until(()=>document.querySelector('.meeting-list .meeting-row'),'无法返回会议库')
    document.querySelector('.meeting-list .meeting-row').click()
    await until(()=>document.querySelector('.rich-page .note-picture img')?.naturalWidth===420,'文档未显示已有图片')
    if(document.querySelector('.note-picture-tools select').value!==currentWidth||!document.querySelector('.rich-page h1'))throw Error('文档未还原尺寸或标题')
    document.querySelector('.notes .switch button:nth-child(2)').click()
    await until(()=>document.querySelector('.note-body .note-picture img')?.naturalWidth===420,'重开会议后图片丢失')
    if(document.querySelector('.note-picture-tools select').value!==currentWidth||
      [...document.querySelectorAll('.note-body textarea')].map(el=>el.value).join('')!==value)
      throw Error('重开会议后图片尺寸或正文变化')
  `)
  await run(`
    document.querySelector('.notes .switch button').click()
    const page=()=>document.querySelector('.rich-page')
    const image=()=>page()?.querySelector('.note-picture img')
    await until(()=>image()?.naturalWidth===420,'图文模式没有加载')
    const wait=()=>new Promise(resolve=>setTimeout(resolve,90))
    const tool=async name=>{
      const button=document.querySelector('.rich-actions [aria-label="'+name+'"]')
      if(!button||button.disabled)throw Error(name+' 不可用')
      button.click();await wait()
    }
    const select=async (el,all=false)=>{
      page().focus()
      const range=document.createRange()
      range.selectNodeContents(el)
      if(!all)range.collapse(false)
      const sel=getSelection();sel.removeAllRanges();sel.addRange(range)
      document.dispatchEvent(new Event('selectionchange'))
      await wait()
    }
    const paragraph=()=>[...page().querySelectorAll('p')].find(p=>p.textContent.includes('投资判断'))
    await select(paragraph(),true)
    await tool('加粗')
    if(!paragraph().querySelector('strong'))throw Error('加粗没有立即显示')
    const tidy=document.querySelector('.rich-ai')
    if(tidy.disabled)throw Error('AI 选区按钮未启用')
    tidy.click()
    await until(()=>document.querySelector('.note-ai pre'),'选区未显示确认')
    const excerpt=document.querySelector('.note-ai pre').textContent
    if(!excerpt.includes('投资判断')||excerpt.includes('会议笔记验收')||excerpt.includes('mc-note:'))throw Error('选区越界')
    document.querySelector('.note-ai').closest('dialog').querySelector('.modal-head button').click()
    await wait()
    await select(paragraph())
    await tool('标记回听位置')
    if(!paragraph().querySelector('.note-anchor'))throw Error('没有回听入口')
    const handle=image().closest('.rich-picture').previousElementSibling.querySelector('[data-block]')
    if(!handle)throw Error('文档块无手柄')
    const drag=new DataTransfer()
    handle.dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:drag}))
    page().dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:drag,clientY:page().getBoundingClientRect().top}))
    await wait()
    if(!(image().compareDocumentPosition(page().querySelector('h1'))&Node.DOCUMENT_POSITION_FOLLOWING))throw Error('图片块未移动到首位')
    await tool('撤销')
    await until(()=>image()&&page().querySelector('h1').compareDocumentPosition(image())&Node.DOCUMENT_POSITION_FOLLOWING,'无法撤销图片移动')
    const width=page().querySelector('.note-picture-tools select')
    width.value='50';width.dispatchEvent(new Event('change',{bubbles:true}))
    await wait()
    page().querySelector('.note-remove').click()
    await until(()=>!image(),'图片未移出')
    await tool('撤销')
    await until(()=>image()?.naturalWidth===420,'未恢复已移出的图片')
    await select(paragraph())
    await tool('插入表格')
    const table=()=>page().querySelector('table')
    const tableCmd=async label=>{
      const btn=[...document.querySelectorAll('.rich-table-actions button')].find(b=>b.textContent===label)
      if(!btn)throw Error('缺少表格工具 '+label)
      btn.click();await wait()
    }
    if(table()?.rows.length!==3)throw Error('没有插入 3 行表格')
    await tableCmd('下方加行');await tableCmd('右侧加列')
    if(table().rows.length!==4||table().rows[0].cells.length!==4)throw Error('表格行列新增失败')
    await tableCmd('删行');await tableCmd('删列')
    if(table().rows.length!==3||table().rows[0].cells.length!==3)throw Error('表格行列删除失败')
    await select(table().rows[1].cells[0].querySelector('p'))
    document.execCommand('insertText',false,'回款情况')
    await until(()=>table().textContent.includes('回款情况'),'不能编辑表格')
    await wait()
    await until(()=>document.querySelector('.notes .work-title').innerText.includes('已保存到本机'),'文档未保存')
    document.querySelector('[aria-label="返回历史会议"]').click()
    await until(()=>document.querySelector('.meeting-list .meeting-row'),'离开文档失败')
    document.querySelector('.meeting-list .meeting-row').click()
    await until(()=>image()?.naturalWidth===420&&table()?.textContent.includes('回款情况'),'重开后图文或表格丢失')
    if(!paragraph().querySelector('.note-anchor')||!paragraph().querySelector('strong'))throw Error('重开未还原回听或格式')
    const last=()=>page().lastElementChild
    const key=(key,opts={})=>page().dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...opts}))
    await select(last())
    key('/')
    await until(()=>document.querySelector('.note-quick'),'快捷插入未打开')
    key('ArrowDown');await wait();key('Enter')
    await until(()=>page().querySelector('ul li p'),'快捷列表未插入')
    if(page().querySelector('ul').textContent.includes('条目'))throw Error('自动写入了占位文字')
    document.execCommand('insertText',false,'一级问题')
    key('Enter');await wait()
    document.execCommand('insertText',false,'追问细节')
    key('Tab');await wait()
    if(!page().querySelector('ul ul')?.textContent.includes('追问细节'))throw Error('文档 Tab 未缩进')
    key('Tab',{shiftKey:true});await wait()
    if(page().querySelector('ul ul')||page().querySelectorAll('ul li').length!==2)throw Error('文档退级失败')
    await select(last())
    await tool('待办')
    document.execCommand('insertText',false,'核对合同')
    await wait()
    const box=page().querySelector('li input[type="checkbox"]')
    if(!box)throw Error('无法创建待办')
    box.click()
    await until(()=>page().querySelector('li input[type="checkbox"]')?.checked,'待办勾选失败')
    await select(last())
    const pasteData=new DataTransfer()
    const canvas=document.createElement('canvas')
    canvas.width=190;canvas.height=60
    const blob=await new Promise(resolve=>canvas.toBlob(resolve))
    pasteData.items.add(new File([blob],'验收画面.png',{type:'image/png'}))
    page().dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:pasteData}))
    await until(()=>page().querySelectorAll('.note-picture img').length===2,'文档粘贴图片失败',500)
    await tool('撤销')
    await until(()=>page().querySelectorAll('.note-picture img').length===1,'撤销粘贴图片失败')
    await wait()
    await until(()=>document.querySelector('.notes .work-title').innerText.includes('已保存到本机'),'列表修改未保存')

  `)
  const rich=store.detail(id)
  if(!rich.noteLayout||!rich.notes.includes('[00:00]')||!rich.notes.includes('mc-note:')||!rich.notes.includes('回款情况')||rich.notes.includes('data:image'))throw Error('富文本与 Markdown 双写错误')
  await run(`
    document.querySelector('.notes .switch button:nth-child(2)').click()
    await until(()=>document.querySelectorAll('.note-body textarea').length>=2,'未切换至文档源文本')
    const last=[...document.querySelectorAll('.note-body textarea')].at(-1)
    last.focus();last.setSelectionRange(last.value.length,last.value.length)
    document.execCommand('insertText',false,'\\n\\n补充后续沟通')
    document.querySelector('.notes .switch button').click()
    await until(()=>document.querySelector('.rich-page .note-anchor')&&document.querySelector('.rich-page table')&&
      document.querySelector('.rich-page .note-picture img')?.naturalWidth===420,'源文本改写后回听、表格或图片丢失')
    if(!document.querySelector('.rich-page').textContent.includes('补充后续沟通'))throw Error('源文本修改未保留')
  `)
  return {follow:true,paused:true,resumed:true,sourceFilter:true,reopened:true}
}
