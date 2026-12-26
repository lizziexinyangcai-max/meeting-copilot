import {audio,texts} from '../shared/meeting-cost.ts'
import { captureTestWindow } from './smoke-capture.ts'
import {recordingContextOptions} from '../shared/capture-policy.ts'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { WebContentsView, type BrowserWindow } from 'electron'

export async function checkSetup(window:BrowserWindow,dir:string){
  const web=window.webContents
  const run=(script:string)=>web.executeJavaScript(`(async()=>{
    const el=s=>document.querySelector(s)
    const button=text=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes(text))
    const until=async (condition,reason)=>{
      for(let i=0;i<100;i++){if(condition())return;await new Promise(r=>setTimeout(r,50))}
      throw Error(reason)
    }
    const require=(ok,reason)=>{if(!ok)throw Error(reason)}
    const scenario=name=>[...document.querySelectorAll('.scenario')].find(b=>b.textContent.includes(name))
    const ready=()=>el('.setup-library .local-report')
    ${script}
  })()`)
  await run(`
    require(!(await copilot.invoke('meeting:list')).length,'需要空白测试资料库')
    await until(ready,'没有显示诊断入口')
    require(!el('.device-panel').textContent.includes('屏幕与系统'),'线下模式不应要求录屏')
    require(el('.service-panel').innerText.includes('未配置'),'未配置时的状态错误')
    const report=el('.local-report pre').textContent
    require(report.split('\\n').length===8&&!report.includes('/')&&!report.includes('@'),'诊断信息包含了多余字段')
    scenario('线上会议').click()
    const windows=copilot.platform==='win32'
    await until(()=>el('.device-panel').textContent.includes(windows?'默认播放设备':'屏幕与系统'),'缺少系统音频说明')
    if(windows)require(report.includes('Windows ')&&!report.includes('macOS'),'Windows 诊断信息错误')
  `)
  await writeFile(join(dir,'setup.png'),(await captureTestWindow(web)).toPNG())
  await run(`
    const choice=el('.start-provider select')
    choice.value='qwen'
    choice.dispatchEvent(new Event('change',{bubbles:true}))
    await until(()=>el('[data-provider=qwen][aria-pressed=true]'),'没有预选百炼')
    require(el('.provider-sheet:not([hidden]) .billing').hostname==='usercenter2.aliyun.com','充值入口不匹配')
    el('[data-budget=plans]').click()
    await until(()=>el('[data-plan=daily]'),'未显示推荐组合')
    el('[data-plan=daily]').click()
    await until(()=>el('[data-plan=daily][aria-pressed=true]'),'选择组合失败')
    require(el('.budget-amount').textContent.includes('1.14'),'例会估算错误')
    const secret=el('[name=llm-key]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(secret,crypto.randomUUID())
    secret.dispatchEvent(new Event('input',{bubbles:true}))
    await until(()=>!el('[value=check-llm]').disabled,'填入密钥后不能测试')
    el('[data-plan=global]').click()
    await until(()=>el('.budget-details').textContent.includes('撤销修改'),'未阻止丢弃密钥')
    require(el('[name=llm-key]').value&&el('[data-plan=daily][aria-pressed=true]'),'未保留密钥')
    el('[data-provider=kimi]').click()
    await until(()=>el('[data-provider=kimi][aria-pressed=true]'),'不能切换服务商')
    require(!el('[name=llm-key]').value&&el('[value=check-llm]').disabled,'密钥泄漏到另一个服务商')
    el('[data-plan=global]').click()
    await until(()=>el('[data-provider=openai-asr][aria-pressed=true]'),'组合未带入语音')
    require(el('[data-provider=openai][aria-pressed=true]'),'组合未带入文字模型')
    el('[data-plan=research]').click()
    await until(()=>el('[data-provider=deepseek][aria-pressed=true]'),'不能选择默认模型')
    require(el('.provider-sheet:not([hidden]) .billing').host==='platform.deepseek.com','充值目标错误')
    await new Promise(r=>setTimeout(r,220))
  `)
  await writeFile(join(dir,'plans.png'),(await captureTestWindow(web)).toPNG())
  await run(`
    require(el('.budget-amount').textContent.includes('2.33'),'尽调估算错误')
    require(el('[data-provider=doubao][aria-pressed=true]'),'切回豆包失败')
    el('[data-budget=usage]').click()
    await until(()=>el('.budget-controls select'),'没有用量选择')
    const tracks=el('.budget-controls select')
    tracks.value='2'
    tracks.dispatchEvent(new Event('change',{bubbles:true}))
    await until(()=>el('.budget-amount').textContent.includes('3.33'),'双路费用未联动')
    el('[data-budget=prices]').click()
    await until(()=>el('.price-list')?.children.length===${texts.length},'定价不全')
    el('.budget-heading button:nth-child(2)').click()
    await until(()=>el('.price-list')?.children.length===${audio.length},'转写价目不全')
    el('[data-budget=aa]').click()
    await until(()=>el('.aa-panel a'),'榜单未显示')
    require(!el('.aa-panel input[type=password]')&&!el('.aa-browser'),'榜单仍要求密钥或自动打开官网')
    const local=await copilot.invoke('settings:board')
    await until(()=>el('.aa-panel').dataset.board===(local?'local':'public'),'默认数据源错误')
    if(local){
      require(el('.aa-panel').textContent.includes('本地选摘'),'缺少来源')
      el('[data-board-choice=public]').click()
    }
    await until(()=>el('.aw-attribution a')&&el('.aa-row'),'缺少公开榜单')
    require(el('.aw-attribution a').hostname==='artificialwatch.com'&&el('.aa-panel').innerText.includes('CC BY 4.0'),'署名不完整')
    require(document.querySelectorAll('.aa-row').length>=5&&!el('.aa-browser'),'没有直出公开百分位')
    for(let i=0;i<180&&el('[data-refresh-state=loading]');i++)await new Promise(r=>setTimeout(r,100))
    require(el('[data-refresh-state=idle]'),'未完成自动检查')
    const search=el('.aa-filter input')
    const type=q=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(search,q)
      search.dispatchEvent(new Event('input',{bubbles:true}))
    }
    const last=[...document.querySelectorAll('.aa-row')].at(-1)
    const rank=last.firstElementChild.innerText
    const model=last.querySelector('strong').innerText
    type(model)
    await until(()=>document.querySelectorAll('.aa-row').length<5,'按模型名查找失败')
    require([...document.querySelectorAll('.aa-row')].some(row=>row.firstElementChild.innerText===rank),'搜索后改写了排名')
    type('')
    await until(()=>document.querySelectorAll('.aa-row').length>=5,'退出检索失败')
    if(local){
      el('[data-board-choice=local]').click()
      await until(()=>el('.aa-panel').dataset.board==='local','不能切回本地选摘')
    }
    el('.meeting-budget').scrollIntoView({block:'start'})
    await new Promise(r=>setTimeout(r,250))
  `)
  await writeFile(join(dir,'aa.png'),(await captureTestWindow(web)).toPNG())
  if(process.argv.includes('--smoke-aa-live')){
    const status=await run(`
      if(!el('.aa-browser'))el('[data-aa-open]').click()
      await until(()=>el('.aa-browser[open]'),'无法打开官网视图')
      for(let i=0;i<180;i++){
        const text=el('.aa-browser [role=status]').textContent
        if(!text||text.includes('暂时'))return text||'已打开'
        await new Promise(r=>setTimeout(r,100))
      }
      throw Error('官网无超时提示')
    `)
    if(status==='已打开'){
      const live=window.contentView.children.find(v=>v instanceof WebContentsView&&v.webContents!==web) as WebContentsView|undefined
      if(!live||!live.getVisible()||live.webContents.session===web.session)throw Error('官网未在隔离视图中打开')
      for(let i=0;i<80&&!/Artificial Analysis/i.test(live.webContents.getTitle());i++)await new Promise(r=>setTimeout(r,100))
      if(!/Artificial Analysis/i.test(live.webContents.getTitle()))throw Error('未能确认 AA 官方页面标题')
    }
    await writeFile(join(dir,'aa-status.txt'),status)
  }
  await run(`
    if(el('.aa-browser')){
      el('.aa-toolbar button:last-child').click()
      await until(()=>!el('.aa-browser'),'无法关闭官网视图')
    }
    const fileInput=el('.aa-import input')
    const source=new DataTransfer()
    const fixture={intelligence_index_version:1,pagination:{page:1,total_pages:1,has_more:false},data:[{id:'test',name:'测试条目',evaluations:{artificial_analysis_intelligence_index:1}}]}
    source.items.add(new File([JSON.stringify(fixture)],'test.json',{type:'application/json'}))
    fileInput.files=source.files
    fileInput.dispatchEvent(new Event('change',{bubbles:true}))
    await until(()=>el('.aa-list')?.textContent.includes('测试条目'),'本地解析 AA 数据失败')
    require(el('.aa-panel').textContent.includes('本机导入'),'未标注数据来源')
    el('[data-budget=aa]').click()
    await until(()=>!el('.budget-details'),'收起失败')
    await new Promise(r=>setTimeout(r,180))
  `)
  await writeFile(join(dir,'providers.png'),(await captureTestWindow(web)).toPNG())
  await run(`
    el('[data-service=asr]').click()
    await until(()=>el('.provider-sheet:not([hidden]) [name=doubao-file-key]'),'语音配置未显示')
    el('[data-provider=openai-asr]').click()
    await until(()=>el('[data-provider=openai-asr][aria-pressed=true]'),'无法切换语音服务')
    require(!el('[name=doubao-file-key]'),'切换后仍显示豆包文件密钥')
    require(el('.provider-sheet:not([hidden]) .billing').host==='platform.openai.com','语音充值地址错误')
    button('返回会前检查').click()
    await until(ready,'退出设置失败')
    require(!(await copilot.invoke('settings:get')).llm.hasKey,'未保存的密钥不应持久化')
  `)
  window.setSize(800,600)
  await run(`
    document.documentElement.dataset.theme='dark'
    await until(()=>innerWidth<=810,'无法测试小窗口')
    for (const item of document.querySelectorAll('.setup-library,.scenario,.device-panel,.service-panel'))
      require(item.scrollWidth<=item.clientWidth+1,'小窗口内容超出边界')
    el('.setup-footer input').click()
    button('配置与测试服务').click()
    await until(()=>button('返回会前检查'),'设置没有返回入口')
    require(el('.provider-area').scrollWidth<=el('.provider-area').clientWidth+1,'窄窗口设置溢出')
    for(const id of ['plans','prices','usage','aa']){
      el('[data-budget='+id+']').click()
      await until(()=>el('[data-budget='+id+'][aria-expanded=true]'),'窄窗口展开失败')
      for(const box of document.querySelectorAll('.meeting-budget,.budget-details,.price-list,.cost-plan,.aa-panel,.budget-controls'))
        require(box.scrollWidth<=box.clientWidth+1,'窄窗口超出边界 '+box.className)
    }
    const filter=el('.provider-sheet:not([hidden]) input[type=search]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(filter,'sonnet')
    filter.dispatchEvent(new Event('input',{bubbles:true}))
    await until(()=>el('[data-provider=claude]')&&!el('[data-provider=ollama]'),'服务商搜索未过滤')
    el('[data-provider=claude]').click()
    await until(()=>el('[data-provider=claude][aria-pressed=true]')&&el('[data-provider=ollama]'),'选择后未恢复列表')
    require(el('.provider-sheet:not([hidden]) .api-destination code').textContent==='https://api.anthropic.com/v1','模型地址不对')
    require(!el('[name=llm-key]').value,'切换后不应带入旧密钥')
    el('[data-provider=ollama]').click()
    await until(()=>el('[data-provider=ollama][aria-pressed=true]'),'Ollama 未选中')
    require(!el('.provider-sheet:not([hidden]) .billing'),'本机服务不应显示充值链接')
    button('返回会前检查').click()
    await until(ready,'无法从设置返回')
    require(el('.setup-footer input').checked&&scenario('线上会议').getAttribute('aria-pressed')==='true','返回时丢失会前选项')
  `)
  window.setSize(1280,820)
  await run(`
    for(const name of ['线上会议','已有录音','线下面谈']){
      if(name!=='线上会议'){
        button('会前检查').click()
        await until(ready,'老用户无法打开会前检查')
        scenario(name).click()
        await until(()=>scenario(name).getAttribute('aria-pressed')==='true','无法切换场景')
      }
      if(name==='已有录音')require(!el('.device-panel').innerText.includes('系统设置'),'导入不需要录音权限')
      el('.setup-next').click()
      await until(()=>el('dialog form'),'未打开会议表单')
      const form=el('dialog form')
      require(form.querySelector('input[type=checkbox]').checked===(name==='线上会议'),'敏感模式传递错误')
      const title=form.querySelector('input')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(title,'测试会议 '+name)
      title.dispatchEvent(new Event('input',{bubbles:true}))
      await new Promise(r=>setTimeout(r,70))
      form.requestSubmit()
      if(name==='已有录音')await until(()=>el('dialog[open] .audio-drop'),'未进入导入面板')
      else{
        await until(()=>el('dialog .mode-card.selected'),'未打开录音设置')
        require(el('dialog .mode-card.selected').innerText.includes(name==='线上会议'?'双音源':'仅麦克风'),'默认音源错误')
        require(!el('dialog .check input:checked:not([disabled])')||name==='线上会议','不应默认开通云端服务')
        if(name==='线上会议')require(el('dialog').innerText.includes('敏感会议'),'敏感会议仍可开启转写')
      }
      el('dialog .modal-head button').click()
      await until(()=>!el('dialog'),'无法取消')
      el('.meeting .back').click()
      await until(()=>button('会前检查'),'无法回到会议列表')
    }
    const meetings=await copilot.invoke('meeting:list')
    require(meetings.length===3&&meetings.every(m=>!m.durationMs),'不应自动录音')
  `)
  return {guided:true,local:true,narrow:true,report:true}
}

// Isolated smoke library only. Generate two independent signals without opening a device or provider.
export async function checkWorklet(window:BrowserWindow){
  await window.webContents.executeJavaScript(`(async()=>{
    const {invoke}=copilot
    const id=(await invoke('meeting:list')).find(row=>row.privateMode).id
    const state=await invoke('capture:prepare',id,'both',false,'',true)
    if(!state.streaming||state.phase!=='starting')throw Error('未启用本机音频处理')
    // Exercise the real silent clock, with no microphone, output device or recording.
    const clock=new AudioContext(${JSON.stringify(recordingContextOptions(true))})
    try{
      if(clock.sinkId?.type!=='none')throw Error('录音处理仍绑定播放设备')
      await clock.resume()
      const start=clock.currentTime
      await new Promise(resolve=>setTimeout(resolve,250))
      if(clock.currentTime<=start)throw Error('无声录音时钟没有运行')
    }finally{await clock.close()}
    const ctx=new OfflineAudioContext(1,32000,16000)
    await ctx.audioWorklet.addModule(new URL('./recorder.js',document.baseURI).href)
    const node=new AudioWorkletNode(ctx,'pcm-recorder',{numberOfInputs:2,numberOfOutputs:1,
      processorOptions:{sources:['system','mic'],streaming:true}})
    for(const [i,hz] of [300,700].entries()){
      const source=ctx.createOscillator()
      source.frequency.value=hz
      source.connect(node,0,i)
      source.start()
    }
    node.connect(ctx.destination)
    const packets=[]
    const chunk=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('未收到双音源分段')),5000)
      node.port.onmessage=({data})=>{
        if(data.packet)packets.push(data)
        if(data.tracks){clearTimeout(timer);resolve(data.tracks)}
      }
    })
    await invoke('capture:ready',id)
    node.port.postMessage({command:'resume'})
    await ctx.startRendering()
    const {mic,system}=await chunk
    if(packets.length!==20||mic[10]===system[10])throw Error('音轨来源或实时分包错误')
    for(const {streamFrame,packet,streamSource} of packets)
      await invoke('capture:stream',id,streamFrame,packet.buffer,streamSource)
    await invoke('capture:write',id,{startFrame:0,tracks:{mic:mic.buffer,system:system.buffer}})
    await invoke('capture:stop',id)
    const result=await invoke('meeting:open',id)
    if(result.sources.sort().join()!=='mic,system'||result.meeting.durationMs!==2000||result.warning)
      throw Error('双轨提交失败 '+result.warning)
  })()`)
}
