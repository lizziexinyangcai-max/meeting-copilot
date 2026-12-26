import { captureTestWindow } from './smoke-capture.ts'
import { checkTranscript } from "./transcript-check.ts"
import { execFile } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { BrowserWindow } from 'electron'
import type { Source } from '../shared/types.ts'
import type { Store } from './database.ts'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { importAudio } from './files.ts'
import { chunkPath, RATE } from './audio.ts'
import { hasSignal } from './asr.ts'
import { writeMinutesWord } from './exports.ts'

export async function smokeCheck(window: BrowserWindow, dir: string, store: Store, root: string, audio: string, fixture?: string, checkMic = false, checkInsights = false, checkSpeakers = false, echoFixture?:string,checkImport=false) {
  const web = window.webContents
  const run = (script:string)=>web.executeJavaScript(script)
  const initial=await run(`(async()=>{
    const meetings=await copilot.invoke('meeting:list')
    for(let i=0;i<35&&!document.querySelector('.library');i++)await new Promise(r=>setTimeout(r,50))
    if(!document.querySelector('.library'))throw Error('工作台没有渲染。')
    return {title:document.title, count:meetings.length}
  })()`)
  await writeFile(join(dir,'library.png'),(await captureTestWindow(web)).toPNG())
  if(process.argv.includes('--smoke-offline-import')){
    if(!fixture||initial.count)throw Error('需要空白测试库和测试语音。')
    const prior=store.create({title:'已有会议',type:'其他',company:'',industry:'',startedAt:new Date().toISOString(),
      location:'',interviewee:'',participants:'',tags:'',background:'',project:'',templateId:'pitch',privateMode:false})
    web.send('meeting-copilot:event',{kind:'changed'})
    await run(`(async()=>{
      for(let i=0;i<60&&!document.querySelector('.library-tools');i++)await new Promise(r=>setTimeout(r,50))
      const button=[...document.querySelectorAll('.library-tools button')].find(b=>b.textContent==='导入录音')
      if(!button)throw Error('缺少首页导入录音入口。')
      button.click()
      const wait=async fn=>{
        for(let i=0;i<100;i++){if(fn())return;await new Promise(resolve=>setTimeout(resolve,80))}
        throw Error('未找到多段录音操作')
      }
      await wait(()=>document.querySelector('.audio-drop'))
      document.querySelector('.audio-drop').click()
      await wait(()=>document.querySelectorAll('.recording-queue li').length===2)
      document.querySelector('[title="下移"]').click()
      await wait(()=>document.querySelector('.recording-queue li strong').textContent.includes('02'))
      document.querySelector('.save-recordings').click()
      const saved=()=>document.querySelectorAll('.saved-recordings li').length
      await wait(()=>saved()===2&&document.querySelector('dialog[open]')?.textContent.includes('转写已导入的录音'))
      const append=document.querySelector('.audio-drop')
      if(!append?.textContent.includes('追加录音')||append.closest('details'))throw Error('原会议未直接显示追加入口')
      append.click()
      await wait(()=>document.querySelectorAll('.recording-queue li').length===3)
      document.querySelector('[title="移出列表"]').click()
      await wait(()=>document.querySelectorAll('.recording-queue li').length===2)
      document.querySelector('.save-recordings').click()
      await wait(()=>saved()===3&&!document.querySelector('.save-recordings'))
      if(document.querySelector('dialog[open] input[type=checkbox]')?.checked)throw Error('追加后未重新确认发送授权。')
    })()`)
    const imported=store.detail(store.list().find(m=>m.id!==prior.meeting.id)!.id)
    if(imported.recordings?.length!==3||!imported.recordings[2].name.includes('03')||!imported.recordings[0].name.includes('02')||imported.recordings[1].startMs!==1000)
      throw Error('合并录音顺序或时间错误')
    if(!imported.sources.includes('import')||imported.segments.length||store.scopes(imported.meeting.id).length)
      throw Error('单独导入未保存或未授权即转写。')
    await writeFile(join(dir,'import.png'),(await captureTestWindow(web)).toPNG())
    return {offlineImport:true,durationMs:imported.meeting.durationMs}
  }
  const id=await run(`(async()=>{
    if(!(await copilot.invoke('meeting:list')).length){
      document.querySelector('.new-side').click()
      await new Promise(r=>setTimeout(r,100))
      const form = document.querySelector('dialog form'), field = form.querySelector('input')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'验收会议 · 音频与工作台');
      field.dispatchEvent(new Event('input',{bubbles:true}));
      await new Promise(r=>setTimeout(r,80))
      form.requestSubmit()
    }else document.querySelector('.meeting-list .meeting-row')?.click()
    for(let i=0;i<100&&!document.querySelector('.rich-page');i++)await new Promise(r=>setTimeout(r,50))
    if(!document.querySelector('.rich-page'))throw Error('文档编辑器未启动。'+document.body.innerText.slice(-160))
    document.querySelector('.notes .switch button:nth-child(2)').click()
    for(let i=0;i<60&&!document.querySelector('.notepad textarea');i++)await new Promise(r=>setTimeout(r,50))
    const note=document.querySelector('.notepad textarea')
    if(!note)throw Error('无法从界面创建或打开会议。')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(note,'# 会议笔记验收\\n\\n记录投资判断与时间锚点。')
    note.dispatchEvent(new Event('input',{bubbles:true}))
    await new Promise(r=>setTimeout(r,650))
    const [meeting]=await copilot.invoke('meeting:list')
    const detail=await copilot.invoke('meeting:open',meeting.id)
    if(!detail.notes.includes('时间锚点'))throw Error('手工笔记未自动保存。')
    const results=await copilot.invoke('meeting:search','验收会议')
    if(!results.length)throw Error('中文历史搜索没有返回会议。')
    return meeting.id
  })()`)
  const slide=zipSync({'ppt/slides/slide1.xml':strToU8('<a:slide xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:p><a:t>合成 PPT：技术联合创始人曾负责两代推理系统，验证采用四块不同的芯片。</a:t></a:p></a:slide>')})
  const pasted=await run(`(async()=>{
    const input=document.querySelector('.notepad textarea')
    const transfer=new DataTransfer()
    transfer.items.add(new File([new Uint8Array(${JSON.stringify([...slide])})],'合成路演.pptx'))
    input.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,clipboardData:transfer}))
    for(let i=0;i<80;i++){
      const slides=await copilot.invoke('materials:list',${JSON.stringify(id)})
      const found=slides.find(item=>item.path==='Notes'&&item.name==='合成路演.pptx')
      if(found){
        const source=await copilot.invoke('materials:open',found.id,${JSON.stringify(id)})
        if(found.error||!source.parts.some(item=>item.location==='幻灯片 1'&&item.text.includes('两代推理系统')))throw Error('Notes PPT 正文未解析。')
        return true
      }
      await new Promise(r=>setTimeout(r,100))
    }
    throw Error('Notes 的 PPT 粘贴未完成。')
  })()`)
  let audioImport=null
  if(checkImport){
    if(initial.count!==0)throw Error('导入转写实测需要隔离的新资料库。')
    audioImport=await run(`(async()=>{
      document.querySelector('.meeting-actions button[title="导入录音整理纪要"]').click()
      const modal=()=>document.querySelector('dialog[open]')
      const button=text=>[...modal().querySelectorAll('button')].find(item=>item.textContent===text)
      const until=async(check,message,steps=70)=>{
        for(let i=0;i<steps;i++){
          const value=await check()
          if(value)return value
          const error=modal()?.querySelector('.form-error')
          if(error)throw Error(error.textContent)
          await new Promise(resolve=>setTimeout(resolve,100))
        }
        throw Error(message)
      }
      await until(()=>modal()?.querySelector('input[type=checkbox]:enabled'),'豆包转写凭据不可用。')
      const savedFirst=${process.argv.includes('--smoke-saved-first')}
      modal().querySelector('.audio-drop').click()
      await until(()=>modal().querySelector('.save-recordings'),'未显示录音列表')
      modal().querySelector('.save-recordings').click()
      await until(()=>button('转写已导入的录音')&&!button('关闭').disabled,'未完成录音导入')
      if(savedFirst){
        await until(()=>button('转写已导入的录音')&&!button('关闭').disabled,'未出现已导入的录音。')
        const saved=await copilot.invoke('meeting:open',${JSON.stringify(id)})
        if(saved.meeting.status!=='review'||saved.segments.length)throw Error('仅导入时不应自动转写。')
        button('关闭').click()
        await until(()=>!modal(),'无法关闭导入窗口。')
        document.querySelector('.meeting-actions button[title="导入录音整理纪要"]').click()
        await until(()=>modal()&&button('转写已导入的录音'),'未能重新打开补转入口。')
      }
      const mode=modal().querySelector('select[aria-label="会后转写方式"]')
      const method=${JSON.stringify(process.argv.includes('--smoke-file-asr')?'standard':'stream')}
      if(!mode)throw Error('未显示会后转写方式。')
      mode.value=method
      mode.dispatchEvent(new Event('change',{bubbles:true}))
      await until(()=>modal().textContent.includes(method==='standard'?'/auc/bigmodel/submit':'/sauc/bigmodel_async'),'转写目标不匹配。')
      const confirm=button('转写已导入的录音')
      if(!confirm?.disabled)throw Error('导入转写需确认发送。')
      modal().querySelector('input[type=checkbox]').click()
      await until(()=>!confirm.disabled,'确认后未能启动录音转写。')
      confirm.click()
      await until(()=>modal()?.querySelector('[role=status]')?.textContent.includes('已处理'),'没有显示后台转写进度。')
      const id=${JSON.stringify(id)}
      const detail=await until(async()=>{
        const state=await copilot.invoke('meeting:open',id)
        if(state.meeting.status==='failed')throw Error(state.warning||'豆包转写失败。')
        if(state.meeting.status==='review'&&state.segments.some(item=>item.source==='import'))return state
      },'豆包未写入导入音频逐字稿。',550)
      await until(()=>!button('关闭')?.disabled,'导入转写窗口未恢复。')
      modal().querySelector('[aria-label="关闭"]').click()
      return {method,savedFirst,durationMs:detail.meeting.durationMs,segments:detail.segments.filter(item=>item.source==='import').length,progress:true}
    })()`)
  }else if (fixture && !store.audio(id,'import').length) {
    await importAudio(store,root,audio,id,fixture)
    web.send('meeting-copilot:event',{kind:'changed',meetingId:id})
  }
  let microphone:null|{segments:number;signal:boolean;seconds:number}=null
  if (checkMic) {
    await run(`(async()=>{
      const wait=async(predicate,message,cycles=80)=>{
        for(let i=0;i<cycles;i++){if(predicate())return;await new Promise(r=>setTimeout(r,125))}
        throw Error(message+' · '+(document.querySelector('.form-error')?.textContent??''))
      }
      const button=(text)=>[...document.querySelectorAll('button')].find(item=>item.textContent.trim()===text)
      const dialog=()=>document.querySelector('dialog[open]')
      button('开始录音').click()
      await wait(()=>dialog()?.querySelector('.mode-card'),'无法打开录音设置')
      dialog().querySelector('.mode-card').click()
      await new Promise(r=>setTimeout(r,100))
      dialog().querySelector('.button.primary').click()
      await wait(()=>document.querySelector('.record-status')?.textContent.includes('正在录音'),'麦克风未进入录音状态',120)
      await new Promise(r=>setTimeout(r,2400))
      button('暂停').click()
      await wait(()=>document.querySelector('.record-status')?.textContent.includes('已暂停'),'录音未暂停')
      await new Promise(r=>setTimeout(r,400))
      button('恢复').click()
      await wait(()=>document.querySelector('.record-status')?.textContent.includes('正在录音'),'录音未恢复')
      await new Promise(r=>setTimeout(r,2400))
      button('结束录音').click()
      await wait(()=>document.querySelector('.record-status')?.textContent.includes('录音待命'),'录音未结束')
    })()`)
    const parts=store.audio(id,'mic')
    if(parts.length < 3) throw Error('录音分段没有完成持久化。')
    const buffers=await Promise.all(parts.map(async part=>(await (await import('node:fs/promises')).readFile(chunkPath(audio,part))).subarray(44)))
    microphone={segments:parts.length,signal:buffers.some(hasSignal),seconds:parts.reduce((sum,part)=>sum+part.frames/16000,0)}
    if(!microphone.signal) throw Error('麦克风分段没有检测到真实声能。')
  }
  const playback=fixture?await run(`(async()=>{
    const expect=(pred,msg)=>new Promise(async(resolve,reject)=>{
      for(let i=0;i<60;i++){if(pred())return resolve(true);await new Promise(r=>setTimeout(r,50))}
      reject(Error(msg+': '+document.querySelector('audio')?.error?.message))
    })
    await expect(()=>Number.isFinite(document.querySelector('audio')?.duration)&&document.querySelector('audio').duration>1,'录音轨道无法加载')
    const audio=document.querySelector('audio')
    audio.currentTime=1.1
    await expect(()=>!audio.seeking&&audio.currentTime>=1.09,'Range 回听无法定位')
    await audio.play()
    await expect(()=>audio.currentTime>1.2,'回听无法播放')
    audio.pause()
    return {duration:audio.duration,seek:audio.currentTime}
  })()`):null
  const ui=await run(`(async()=>{
    const toggle=document.querySelector('.sidebar-toggle')
    toggle.click()
    await new Promise(r=>setTimeout(r,100))
    if(!document.querySelector('.sidebar-rail'))throw Error('侧栏未收起。')
    document.querySelector('.sidebar-rail button').click()
    await new Promise(r=>setTimeout(r,100))
    if(!document.querySelector('.sidebar'))throw Error('侧栏未展开。')
    const tab=text=>[...document.querySelectorAll('[role=tab]')].find(el=>el.textContent.trim().startsWith(text))
    if(document.querySelector('.timeline-strip')||tab('时间线'))throw Error('时间轴仍显示。')
    if(!tab('会议笔记')||!tab('核心摘要')||!tab('待核实事项')||document.querySelector('.live-summary'))throw Error('笔记没有独占工作区。')
    const rightResize=document.querySelector('[aria-label="调整笔记与会议助手宽度"]')
    const width=rightResize.getAttribute('aria-valuenow')
    rightResize.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}))
    tab('核心摘要').click()
    await new Promise(r=>setTimeout(r,100))
    if(rightResize.getAttribute('aria-valuenow')===width)throw Error('笔记宽度调整未生效。')
    if(!document.querySelector('.live-summary')||document.querySelector('.notepad').offsetHeight||!tab('尽调问题'))throw Error('摘要面板未单独显示。')
    tab('尽调问题').click()
    await new Promise(r=>setTimeout(r,100))
    if(!document.querySelector('.diligence-pane'))throw Error('尽调问题面板未打开。')
    const workspaceTab=text=>[...document.querySelectorAll('.work-area [role=tab]')].find(el=>el.textContent.trim()===text)
    workspaceTab('会议材料')?.click()
    await new Promise(r=>setTimeout(r,150))
    if(!document.querySelector('.materials-pane .material-drop'))throw Error('会议材料没有渲染。')
    workspaceTab('会议笔记')?.click()
    await new Promise(r=>setTimeout(r,100))
    const workspaceButton=text=>[...document.querySelectorAll('.work-area button')].find(el=>el.textContent.trim()===text)
    workspaceButton('截图记录')?.click()
    await new Promise(r=>setTimeout(r,100))
    if(![...document.querySelectorAll('.work-area button')].some(button=>button.textContent.includes('选择窗口并截图')))throw Error('截图入口没有渲染。')
    workspaceButton('返回笔记')?.click()
    workspaceTab('完整纪要')?.click()
    await new Promise(r=>setTimeout(r,100))
    workspaceButton('导入录音整理纪要')?.click()
    await new Promise(r=>setTimeout(r,100))
    if(!document.querySelector('dialog[open] .audio-drop'))throw Error('会后录音窗口未打开。')
    document.querySelector('dialog[open] [aria-label="关闭"]').click()
    workspaceTab('会议笔记')?.click()
    tab('实时逐字稿').click()
    await new Promise(r=>setTimeout(r,100))
    if(![...document.querySelectorAll('.panel-filter button')].some(button=>button.textContent==='实时翻译'))throw Error('找不到实时翻译按钮。')
    if(${!checkMic&&initial.count===0}){
      [...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='开始录音')?.click()
      await new Promise(r=>setTimeout(r,150))
      if(!document.querySelector('.mode-card[aria-pressed="true"]')?.textContent.includes('双音源'))throw Error('首次打开时未选中双音源。')
      const echo=[...document.querySelectorAll('dialog label')].find(label=>label.textContent.includes('消除外放回声'))
      if(!echo?.querySelector('input')?.checked)throw Error('外放回声消除默认未启用。')
      document.querySelector('dialog[open] .modal-actions button')?.click()
    }
    return {sidebar:true,summary:true,questions:true,timelineRemoved:true,translationControl:true,materials:true,screenshots:true}

  })()`)
  let live:null|{tested:boolean;versions?:number;questions?:number;materialEvidence?:boolean;reason?:string}=null
  let translation:null|{tested:boolean;reason?:string}=null
  let word:null|{tested:boolean;version:number;longInstructions:number}=null
  if(checkInsights){
    if(initial.count!==0)throw Error('云端分析测试只允许从空白资料库启动。')
    const credentials=await run("Promise.race([copilot.invoke('settings:get'),new Promise(r=>setTimeout(()=>r(null),45000))])")
    if(!credentials?.llm?.hasKey)live={tested:false,reason:credentials?.credentialAccess==='keychain-unavailable'
      ?'固定版尚未获得钥匙串访问授权。':'隔离应用无法使用已配置的 DeepSeek Key。'}
    else {
      await run(`(async()=>{
        const id=${JSON.stringify(id)}
        const settings=await copilot.invoke('settings:get')
        const scope=await copilot.invoke('materials:consent',id)
        const target=settings.taskDestinations?.analysis??{baseUrl:settings.llm.baseUrl,model:settings.chatModel||settings.llm.model}
        await copilot.invoke('insights:enable',id,true,target,scope.token)
      })()`)
      const hasSlideEvidence=()=>store.insights(id).questions.some(item=>item.materials?.some(ref=>
        ref.name==='合成路演.pptx'&&ref.location==='幻灯片 1'&&ref.text.includes('两代推理系统')))
      for(let step=0;step<125&&!hasSlideEvidence();step++){
        const record=store.insightRecord(id)
        if(record.notesFingerprint)break
        const status=await run("copilot.invoke('insights:status',"+JSON.stringify(id)+")")
        if(status.phase==='error')throw Error('幻灯片分析失败。'+status.message)
        await new Promise(resolve=>setTimeout(resolve,200))
      }
      if(!hasSlideEvidence())throw Error('真实模型未生成带 PPT 原文引用的追问。')
      await run(`(async()=>{
        const tab=[...document.querySelectorAll('.right-panel [role=tab]')].find(item=>item.textContent.trim().startsWith('尽调问题'))
        tab.click()
        for(let i=0;i<35;i++){
          if(document.querySelector('.diligence-pane')?.textContent.includes('合成路演.pptx · 幻灯片 1')){
            document.querySelector('.right-panel [aria-label="实时逐字稿"]').click()
            return
          }
          await new Promise(r=>setTimeout(r,80))
        }
        throw Error('尽调面板未显示真实幻灯片引用。')
      })()`)
      store.appendLiveSegment(id,'smoke:synthetic',{
        id:'synthetic-dd-01',source:'import',startMs:0,endMs:4200,corrected:null,confidence:null,starred:false,
        raw:'这是一条合成的技术尽调测试记录。虚构公司松果系统科技去年签约人民币1200万元。确认收入尚未披露，最大客户收入占比也没有公布，目前只有一家客户验证过规模化上线。'
      })
      web.send('meeting-copilot:event',{kind:'changed',meetingId:id})
      await run("copilot.invoke('insights:retry',"+JSON.stringify(id)+")")
      for(let step=0;step<150;step++){
        const state=store.insights(id)
        if(state.versions?.length&&state.questions.length){
          live={tested:true,versions:state.versions.length,questions:state.questions.length,
            materialEvidence:hasSlideEvidence()}
          break
        }
        const status=await run("copilot.invoke('insights:status',"+JSON.stringify(id)+")")
        if(status.phase==='error'){live={tested:false,reason:status.message};break}
        await new Promise(resolve=>setTimeout(resolve,200))
      }
      await run("copilot.invoke('insights:disable',"+JSON.stringify(id)+")")
      live ??= {tested:false,reason:'等待实际 DeepSeek 生成结果超时。'}
      const english='We improved our gross margin from forty to fifty percent last year. The team replaced three manual testing steps with an automated workflow. Our largest pilot is still running, so the improvement should not be interpreted as a full-year forecast. The engineering team will report the pilot results when it has verified the measurements.'
      store.appendLiveSegment(id,'smoke:english',{
        id:'synthetic-english',source:'import',startMs:4200,endMs:8400,corrected:null,confidence:null,starred:false,raw:english,
      })
      await run("copilot.invoke('translation:enable',"+JSON.stringify(id)+",true)")
      for(let step=0;step<150;step++){
        const segment=store.segments(id).find(item=>item.id==='synthetic-english')
        if(segment?.raw===english&&segment.translation?.original===english&&/\p{Script=Han}/u.test(segment.translation.text)){
          translation={tested:true};break
        }
        const status=await run("copilot.invoke('translation:status',"+JSON.stringify(id)+")")
        if(status.phase==='error'){translation={tested:false,reason:status.message};break}
        await new Promise(resolve=>setTimeout(resolve,200))
      }
      await run("copilot.invoke('translation:disable',"+JSON.stringify(id)+")")
      translation ??= {tested:false,reason:'等待实际 DeepSeek 译文超时。'}
      await run(`(async()=>{
        await new Promise(r=>setTimeout(r,350))
        document.querySelectorAll('.work-area [role=tab]')[1].click()
        await new Promise(r=>setTimeout(r,150))
        if(${live.tested}&&!document.querySelector('.summary-version .summary-name'))throw Error('已保存摘要未显示可回听的发言。')
        if(${translation.tested}&&!document.querySelector('.segment-translation'))throw Error('逐字稿未显示已保存的译文。')
      })()`)
      const prompt='首个二级标题必须是「技术证据与商业假设」。请按该标题整理有效会议事实。保留 1200 万元的签约口径。'
      store.saveTemplate({id:'smoke-word',name:'合成验收版式',prompt,builtin:false,wordLayout:{
        name:'synthetic-layout.docx',body:{font:'Arial',eastAsia:'宋体',size:22},headings:[{font:'Arial',eastAsia:'黑体',size:32}],
      }})
      const instructions='使用「技术证据与商业假设」作为第一节的标题，用二级 Markdown 标题标记。'.repeat(75)
      const generated=await run(`copilot.invoke('ai:generate',${JSON.stringify(id)},'smoke-word','detailed',${JSON.stringify(instructions)},true)`)
      if(!generated?.id||!generated.content.includes('技术证据与商业假设'))throw Error('真实模型未按长指令生成验收纪要。')
      const saved=store.detail(id).documents.find(item=>item.id===generated.id)
      if(!saved?.wordLayout)throw Error('真实生成的纪要没有保存版式快照。')
      const wordPath=join(dir,'synthetic-minutes.docx')
      await writeMinutesWord(wordPath,'合成 Word 纪要',saved)
      const xml=strFromU8(unzipSync(await readFile(wordPath))['word/document.xml'])
      if(!xml.includes('技术证据与商业假设')||!xml.includes('w:eastAsia="宋体"'))throw Error('Word 正文或字体未写入。')
      word={tested:true,version:saved.version,longInstructions:instructions.length}
    }
  }
  let speakerReport:null|{tested:boolean;labels?:number;rawGroups?:number;voiceGroups?:number;identified?:number;reason?:string}=null
  if(checkSpeakers){
    if(initial.count!==0 || !fixture)throw Error('说话人测试需要空白测试资料库和合成音频。')
    const hasKey=await run("Promise.race([copilot.invoke('settings:get').then(s=>s.asr.hasKey),new Promise(r=>setTimeout(()=>r(false),8000))])")
    if(!hasKey)speakerReport={tested:false,reason:'隔离应用无法使用已配置的豆包 Key。'}
    else {
      try {
        await run("copilot.invoke('asr:retry',"+JSON.stringify(id)+",false,true)")
        const identified=await run("copilot.invoke('speakers:rebuild',"+JSON.stringify(id)+")")
        const labels=new Set(store.segments(id).flatMap(item=>item.speaker?[item.speaker.id]:[]))
        const rawGroups=new Set(store.segments(id).flatMap(item=>item.speaker?[item.source+':'+item.speaker.groupStartMs+':'+item.speaker.id]:[]))
        const voiceGroups=new Set(store.segments(id).flatMap(item=>item.speaker?.voice?[item.speaker.voice]:[]))
        speakerReport={tested:identified>0&&voiceGroups.size>=2,labels:labels.size,rawGroups:rawGroups.size,voiceGroups:voiceGroups.size,identified}
      } catch(error){speakerReport={tested:false,reason:(error as Error).message}}
    }
  }
  let transcript
  if(process.argv.includes('--smoke-transcript')){
    if(initial.count!==0)throw Error('需要隔离的空白资料库。')
    transcript=await checkTranscript(web,store,id)
  }
  await writeFile(join(dir,'workbench.png'),(await captureTestWindow(web)).toPNG())
  let echo=null
  if(echoFixture){
    if(initial.count!==0)throw Error('外放测试需要空白测试资料库。')
    const measureTrack=async(meetingId:string, source:Source)=>{
      let samples=0,power=0
      const chunks=store.audio(meetingId,source)
      const stride=8
      const end=chunks.length?chunks.at(-1)!.startFrame+chunks.at(-1)!.frames:0
      const downsampled=new Float32Array(Math.ceil(end/stride))
      for(const chunk of chunks){
        const pcm=await readFile(chunkPath(audio,chunk))
        for(let i=0;i<chunk.frames;i++)downsampled[Math.floor((i+chunk.startFrame)/stride)]+=pcm.readInt16LE(44+i*2)/32768/stride
        for(let i=Math.max(0,Math.round(3.5*RATE)-chunk.startFrame);i<chunk.frames;i++){
          const value=pcm.readInt16LE(44+i*2)/32768
          power+=value*value
          samples++
        }
      }
      return {rms:samples?Math.sqrt(power/samples):0,seconds:samples/RATE,downsampled}
    }
    const record=async(enabled:boolean)=>{
      const {meeting}=store.create({...store.get(id),title:'本机外放验收',privateMode:true})
      const args=JSON.stringify([meeting.id,'both',false,'',enabled])
      await run(`copilot.invoke('capture:prepare',...${args})`)
      try {await promisify(execFile)('/usr/bin/afplay',['-t','9','-v','0.5',echoFixture])}
      finally {await run(`copilot.invoke('capture:stop',${JSON.stringify(meeting.id)})`)}
      const {downsampled:micSamples,...mic}=await measureTrack(meeting.id,'mic')
      const {downsampled:systemSamples,...system}=await measureTrack(meeting.id,'system')
      // Measure only the part of the microphone signal coherent with the speaker at a plausible delay.
      const rate=RATE/8, first=rate*4, last=Math.min(micSamples.length,systemSamples.length)-rate/2
      let peak=0,delay=0
      for(let lag=-rate/4;lag<=rate/2;lag++){
        let dot=0,power=0
        for(let i=first;i<last;i+=2){
          const far=systemSamples[i-lag]
          dot+=far*micSamples[i]
          power+=far*far
        }
        const gain=power?Math.abs(dot/power):0
        if(gain>peak){peak=gain;delay=lag/rate*1000}
      }
      return {mic,system,echoGain:peak,echoDelayMs:delay,warning:store.detail(meeting.id).warning}
    }
    const raw=await record(false), processed=await record(true)
    echo={raw,processed}
    if(raw.system.seconds<1||processed.system.seconds<1||raw.mic.seconds<1||processed.mic.seconds<1)throw Error('实际设备未保存两条音轨。')
    if(processed.warning)throw Error(processed.warning)
  }
  let fileKeySettings=null
  if(process.argv.includes('--smoke-file-key')){
    fileKeySettings=await run(`(async()=>{
      const wait=async(check)=>{
        for(let i=0;i<120;i++){
          if(await check())return
          await new Promise(r=>setTimeout(r,100))
        }
        throw Error('文件密钥设置界面未完成操作。')
      }
      const before=await copilot.invoke('settings:get')
      if(before.asr.hasKey||before.llm.hasKey||before.credentialAccess)throw Error('需要独立的空白密钥库。')
      const input=()=>document.querySelector('[name="doubao-file-key"]')
      const button=()=>document.querySelector('.settings-footer button')
      document.querySelector('.theme-settings').click()
      await wait(()=>document.querySelector('[data-service=asr]'))
      document.querySelector('[data-service=asr]').click()
      await wait(()=>input()&&button())
      if(input().type!=='password'||input().value)throw Error('密钥输入框不应回显已保存的内容。')
      if(before.hasAsrFileKey){
        const clear=document.querySelector('.file-key-settings input[type=checkbox]')
        if(!clear)throw Error('找不到清除入口。')
        clear.click()
      }else{
        const key=crypto.randomUUID()
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input(),key)
        input().dispatchEvent(new Event('input',{bubbles:true}))
        await wait(()=>!document.querySelector('[value=check-file]').disabled)
      }
      await new Promise(r=>setTimeout(r,100))
      button().click()
      await wait(async()=>!button().disabled&&!input().value&&(await copilot.invoke('settings:get')).hasAsrFileKey!==before.hasAsrFileKey)
      const after=await copilot.invoke('settings:get')
      if(after.asr.hasKey||after.llm.hasKey||'asrFileKey' in after)throw Error('其他凭据状态异常。')
      return {saved:after.hasAsrFileKey,cleared:before.hasAsrFileKey,masked:true}
    })()`)
    await writeFile(join(dir,'settings.png'),(await captureTestWindow(web)).toPNG())
  }
  return {transcript,fileKeySettings,electron:process.versions.electron,sqlite:true,initial,meetingId:id,playback,microphone,ui,live,translation,word,speakerReport,echo,audioImport,noteSaved:true,pasted,search:true}
}
