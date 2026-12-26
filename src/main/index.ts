import { portalUrl, rememberModels } from '../shared/provider-catalog.ts'
import {spawn} from 'node:child_process'
import {checkUpdate,updateURL,downloadUpdate} from './updates.ts'
import { OfficialView } from './aa-view.ts'
import { publicBoard } from './public-board.ts'
import { localReading } from './aa-board.ts'
import { probeProvider } from './provider-probe.ts'
import { configuredProviders, hasFileKey, providerKey, updateProviderKeys, type ProviderKind } from './provider-keys.ts'
import { app, BrowserWindow, desktopCapturer, dialog, ipcMain, Menu, nativeImage, nativeTheme, powerSaveBlocker, protocol, session, shell, systemPreferences, Tray } from 'electron'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { cp, stat, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Readable } from 'node:stream'
import { instantiate, type WebRtcAudioProcessing } from '@ai-ecoverse/wasm-webrtc-audio-processing'
import type { AppEvent, CitationMap, Commands, ModelTask, Settings, Source } from '../shared/types.ts'
import { Store } from './database.ts'
import { isSource, parseRange, recoverAudio, safeId, totalFrames, wavRange, exportTrack, RATE } from './audio.ts'
import { Recording } from './recording.ts'
import { AsrJobs } from './asr.ts'
import { expansionSuggestions } from '../shared/diligence.ts'
import { ask, editExcerpt, standalone, citationsFor, evidenceFor, generate } from './ai.ts'
import { CompatibleAsr, CompatibleLlm, validateAsrEndpoint, validateBaseUrl } from './providers.ts'
import { exportText, writeMinutesWord } from './exports.ts'
import { DoubaoFileAsr, savedAudioProvider } from './doubao-file.ts'
import { DoubaoAsr } from './doubao.ts'
import { doubao } from '../shared/provider-presets.ts'
import { activateRestore, createBackup, importAudio, stageRestore } from './files.ts'
import { nativeDevices } from './native-capture.ts'
import { SecretAccessError, Secrets } from './secrets.ts'
import { smokeCheck } from './smoke.ts'
import { InsightSessions } from './insights.ts'
import { TranslationSessions } from './translation.ts'
import { Knowledge, materialTypes, parseInWorker, parseWordInWorker, readMaterial } from './knowledge.ts'
import { activeTranscriptFeatures, AgentPolicies, ContextEngine, MeetingStateManager, MeetingTools } from './agent.ts'
import { ModelRouter } from './model-router.ts'
import { FeishuConnector } from './feishu.ts'
import { feishuAcceptance, visionAcceptance } from './acceptance.ts'
import { replayMeeting } from './replay.ts'
import { checkLocalVoices } from './speaker-check.ts'
import { checkSetup, checkWorklet } from './setup-check.ts'
import { checkDevice } from './readiness.ts'
import { SpeakerJobs } from './speaker-jobs.ts'

const windows=process.platform==='win32'
app.setName('Meeting Copilot')
if(windows)app.setAppUserModelId('app.meetingcopilot.desktop')
const smoke = process.argv.find(arg=>arg.startsWith('--smoke-check='))?.slice('--smoke-check='.length)
// GitHub's virtual Mac display has no accelerated EGL context.
if (smoke && process.platform === 'darwin' && process.env.GITHUB_ACTIONS === 'true') app.disableHardwareAcceleration()
const fixture = process.argv.find(arg=>arg.startsWith('--smoke-fixture='))?.slice('--smoke-fixture='.length)
const checkImport=!!smoke&&!!fixture&&process.argv.includes('--smoke-import')
const echoFixture = process.argv.find(arg=>arg.startsWith('--smoke-echo='))?.slice('--smoke-echo='.length)
const checkVision=process.argv.includes('--smoke-vision')
const checkFeishu=process.argv.includes('--smoke-feishu')
const replayFixture = process.argv.find(arg=>arg.startsWith('--smoke-replay='))?.slice('--smoke-replay='.length)
const dataParent=windows&&process.env.LOCALAPPDATA||app.getPath('appData')
app.setPath('userData',smoke ? join(smoke,'data') : join(dataParent,'Meeting Copilot'))
protocol.registerSchemesAsPrivileged([{scheme:'meeting-audio',privileges:{standard:true,secure:true,supportFetchAPI:true,stream:true}}])

let win: BrowserWindow | null = null
let store: Store
let recording: Recording
let insights: InsightSessions
let translations: TranslationSessions
let knowledge: Knowledge
let tray: Tray | undefined
let preventSleep: number | undefined
let restoring = false
let quitting = false
let filesBusy = false
let settingsBusy = false
const aiTasks = new Map<string,AbortController>()
const uiFile = join(__dirname,'ui','index.html')
const uiUrl = pathToFileURL(uiFile).href
const emit = (event: AppEvent) => {
  if (win && !win.isDestroyed()) win.webContents.send('meeting-copilot:event',event)
  if (event.kind==='changed' && event.meetingId) {
    insights?.notify(event.meetingId)
    translations?.notify(event.meetingId)
  }
}
const changed = (id?: string) => emit({kind:'changed',meetingId:id})

function showWindow() {
  if(win?.isMinimized())win.restore()
  win?.show()
  win?.focus()
}

function indicator(phase?: string) {
  if(windows){
    win?.setProgressBar(phase?1:-1,{mode:phase==='paused'?'paused':'normal'})
    if(phase&&preventSleep===undefined)preventSleep=powerSaveBlocker.start('prevent-app-suspension')
    if(!phase&&preventSleep!==undefined){powerSaveBlocker.stop(preventSleep);preventSleep=undefined}
    return
  }
  if (!phase) {
    tray?.destroy()
    tray = undefined
    if (preventSleep !== undefined) powerSaveBlocker.stop(preventSleep)
    preventSleep = undefined
    app.dock?.setBadge('')
    return
  }
  if (preventSleep === undefined) preventSleep = powerSaveBlocker.start('prevent-app-suspension')
  if (!tray) {
    tray = new Tray(nativeImage.createEmpty())
    tray.on('click',showWindow)
    tray.setContextMenu(Menu.buildFromTemplate([{label:'打开录音工作台',click:showWindow}]))
  }
  const title = phase==='paused'?'Ⅱ 录音暂停':phase==='starting'?'◉ 连接音源':'● 录音中'
  tray.setTitle(title)
  app.dock?.setBadge(phase==='paused'?'Ⅱ':'●')
}

let official:OfficialView
function createWindow() {
  win = new BrowserWindow({
    width:1380,height:880,minWidth:780,minHeight:560,backgroundColor:'#f6f6f1',
    ...(windows?{autoHideMenuBar:true}:{titleBarStyle:'hiddenInset' as const,trafficLightPosition:{x:18,y:18}}),
    webPreferences:{preload:join(__dirname,'preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,
      backgroundThrottling:false,devTools:!!smoke},
  })
  official=new OfficialView(win)
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  win.webContents.on('will-navigate',event=>event.preventDefault())
  win.webContents.on('render-process-gone',(_,details)=>{
    const active = recording?.active
    if (active) void recording.stop(active.meetingId,'录音界面异常退出。已保存的录音仍可回听。').catch(()=>{})
    if (!quitting && details.reason!=='clean-exit') win?.webContents.reload()
  })
  win.on('close',event=>{
    if (!quitting && (recording?.active || filesBusy || aiTasks.size)) {event.preventDefault();if(windows)win?.minimize();else win?.hide()}
  })
  win.on('closed',()=>{win=null})
  return win
}

function protocolResponse(req: Request, audioRoot: string) {
  const url = new URL(req.url)
  const source = url.pathname.slice(1)
  const id = url.hostname
  if (!safeId(id) || !isSource(source) || !['GET','HEAD'].includes(req.method)) return new Response(null,{status:404})
  const chunks = store.audio(id,source)
  if (!chunks.length) return new Response(null,{status:404})
  const frames = totalFrames(store.audio(id))
  const size = 44+frames*2
  const range = req.headers.get('range')
  const section = parseRange(range,size)
  if (!section) return new Response(null,{status:416,headers:{'Content-Range':`bytes */${size}`}})
  const [start,end] = section
  const stream = req.method==='HEAD' ? null : Readable.toWeb(Readable.from(wavRange(audioRoot,chunks,frames,start,end))) as ReadableStream<Uint8Array>
  return new Response(stream,{status:range?206:200,headers:{'Content-Type':'audio/wav','Accept-Ranges':'bytes',
    'Content-Length':String(end-start+1),'Cache-Control':'no-store',...(range?{'Content-Range':`bytes ${start}-${end}/${size}`}:{})}})
}

async function initialize() {
  const userData = app.getPath('userData')
  const root = join(userData,'library')
  const audio = join(root,'audio')
  const binary = (windows||smoke&&process.argv.includes('--smoke-worklet'))?null:join(process.resourcesPath,'../MacOS/meeting-audio')
  await mkdir(audio,{recursive:true,mode:0o700})
  store = new Store(join(root,'meetings.sqlite'))
  recoverAudio(audio,store)
  const secrets = new Secrets(join(userData,'provider-secrets.enc'))
  const router=new ModelRouter(store,()=>secrets.read())
  const feishu=new FeishuConnector(store,secrets)
  protocol.handle('meeting-audio',req=>protocolResponse(req,audio))
  const view = () => {
    if (!win) throw Error('会议窗口未打开。')
    return win
  }
  const settings = async ():Promise<Settings> => {
    const value = {...store.getSettings(),taskDestinations:router.destinations()}
    try {
      const keys = await secrets.read()
      const hasKey=(kind:ProviderKind)=>keys[kind]?.url===value[kind].baseUrl && !!keys[kind]?.key
      return {...value,savedProviders:configuredProviders(keys),hasAsrFileKey:hasFileKey(keys),asr:{...value.asr,hasKey:hasKey('asr')},llm:{...value.llm,hasKey:hasKey('llm')}}
    } catch (error) {
      if (!(error instanceof SecretAccessError)) throw error
      return {...value,asr:{...value.asr,hasKey:false},llm:{...value.llm,hasKey:false},credentialAccess:error.reason}
    }
  }
  const config = async (kind:ProviderKind, chat = false, file = false) => {
    const saved = store.getSettings()
    const {baseUrl,model} = saved[kind]
    const endpoint = kind==='asr' ? validateAsrEndpoint(baseUrl,model) : validateBaseUrl(baseUrl)
    const key = providerKey(await secrets.read(),kind,endpoint,file)
    if (!model.trim()) throw Error('请先在设置中配置模型名称。')
    if (!key && !['localhost','127.0.0.1','[::1]'].includes(new URL(endpoint).hostname)) throw Error('请先在设置中配置 '+kind.toUpperCase()+' API Key。')
    return {baseUrl:endpoint,model:chat && saved.chatModel.trim() || model,key}
  }
  const createAsr = async () => {
    const resolved = await config('asr')
    return resolved.baseUrl===doubao.baseUrl ? new DoubaoAsr(resolved) : new CompatibleAsr(resolved)
  }
  const modelFor=async(task:ModelTask,id?:string)=>{
    const profile=router.profileFor(task)
    if(task==='vision'&&(profile?!profile.vision:!router.defaultVision()))throw Error('请先为截图分析选择支持图片输入的模型。')
    if(profile&&['analysis','brief','translation'].includes(task)&&!profile.json)throw Error('该任务需要支持结构化输出的模型。')
    const configValue=profile?await router.config(profile):{...await config('llm',task!=='documents'),
      ...(task==='vision'?{maxTokens:1600,timeoutMs:60000}:{})}
    return {destination:{baseUrl:configValue.baseUrl,model:configValue.model},provider:router.provider(configValue,profile,id)}
  }
  insights=new InsightSessions(store,emit)
  translations=new TranslationSessions(store,emit)
  const speakers=new SpeakerJobs(store,audio,id=>changed(id))
  app.on('will-quit',()=>speakers.clear())
  const refreshSpeakers=(id:string)=>{
    void speakers.refresh(id).catch(error=>{
      if(store.list().some(meeting=>meeting.id===id)){
        const waiting=store.segments(id).filter(part=>part.speaker?.local==='pending')
        if(!waiting.length)return
        store.saveVoices(id,waiting.map(part=>({part})))
        store.warning(id,error.message)
        changed(id)
      }
    })
  }
  const asr = new AsrJobs(store,audio,createAsr,emit,speakers.enabled?refreshSpeakers:undefined)
  let echoModule:WebRtcAudioProcessing|undefined
  recording = new Recording(store,audio,binary,asr,emit,indicator,()=>{
    echoModule??=instantiate(readFileSync(join(__dirname,'webrtc-audio-processing.wasm')))
    return echoModule.create({sampleRate:RATE})
  })
  knowledge=new Knowledge(store,()=>Boolean(recording.active||filesBusy||restoring))
  knowledge.begin()
  const policies=new AgentPolicies(store)
  const meetingState=new MeetingStateManager(store)
  let context=new ContextEngine(meetingState,new MeetingTools(knowledge))
  const busy = () => Boolean(recording.active || filesBusy || aiTasks.size || asr.busy)
  const idle = (id:string) => {
    store.get(id)
    if (recording.active?.meetingId===id || asr.isRunning(id) || aiTasks.has(id) || filesBusy) throw Error('请先结束此会议正在进行的录音或模型任务。')
  }
  const standaloneModel=async(id:string,target:import('../shared/types.ts').ModelDestination)=>{
    const {destination,provider}=await modelFor('chat',id)
    if(target?.model!==destination.model||target.baseUrl!==destination.baseUrl)throw Error('问答模型已变更，请刷新并重新确认发送目标。')
    return provider
  }
  const consent = (id:string, allowed:boolean) => {
    if (allowed!==true || store.get(id).privateMode) throw Error('当前会议未授权外部模型调用。')
  }
  const startAgent=async(id:string,allowed:boolean,destination?:{baseUrl:string;model:string},trigger=false,materialToken?:string)=>{
    consent(id,allowed)
    if(filesBusy||settingsBusy)throw Error('请等待当前操作完成。')
    const policy=()=>policies.read('meeting',id).effective
    if(!activeTranscriptFeatures(policy()))throw Error('请先开启至少一项实时分析。')
    const {provider,destination:actual}=await modelFor('analysis',id)
    if(destination&&(actual.baseUrl!==destination.baseUrl||actual.model!==destination.model))throw Error('模型设置已变更，请重新确认发送目标。')
    consent(id,allowed)
    const local=['127.0.0.1','localhost','[::1]'].includes(new URL(actual.baseUrl).hostname)
    if(materialToken&&(knowledge.consentScope(id).token!==materialToken||!destination))throw Error('资料范围已变更，请重新确认。')
    const permitMaterial=()=>local||!!materialToken&&knowledge.consentScope(id).token===materialToken
    if(materialToken&&insights.status(id).enabled)insights.disable(id)
    const runtime=insights.enable(id,provider,{policy,context,permitMaterial},trigger)
    return trigger&&runtime.enabled?insights.retry(id):runtime
  }
  const modelTask = async <T>(id:string,allowed:boolean,operation:string,run:(signal:AbortSignal)=>Promise<T>) => {
    consent(id,allowed)
    if (filesBusy || aiTasks.has(id)) throw Error('等当前任务结束后再试。')
    const controller = new AbortController()
    aiTasks.set(id,controller)
    try { return await run(controller.signal) }
    catch (err) {
      if (controller.signal.aborted) throw Error('已取消模型调用。')
      throw err
    } finally {
      aiTasks.delete(id)
      emit({kind:'activity',meetingId:id,operation})
      changed(id)
    }
  }
  const filterStatus = (status: unknown) => status === 'review' || status === 'done'
  type HandlerTable = {[K in keyof Commands]:(...args:Commands[K]['a'])=>Commands[K]['r']|Promise<Commands[K]['r']>}
  const ranks=publicBoard(userData,{
    busy:()=>busy()||restoring,
    offline:!!smoke&&!process.argv.includes('--smoke-public-live'),
    request:(url,init)=>session.fromPartition('public-benchmarks',{cache:false}).fetch(url,init),
  })
  app.once('will-quit',ranks.close)
  const version=JSON.parse(readFileSync(join(__dirname,'package.json'),'utf8')).version
  const installed=windows&&!!process.env.LOCALAPPDATA&&process.execPath.toLowerCase()===
    join(process.env.LOCALAPPDATA,'Programs','Meeting Copilot','Meeting Copilot.exe').toLowerCase()
  const checkRelease=()=>checkUpdate(version,fetch,windows&&!installed)
  let percent=-1,installing=false,updateMessage=''
  let download:AbortController|undefined
  const updateBusy=()=>busy()||settingsBusy||restoring||installing
  function preference(on?:boolean){
    if(typeof on==='boolean')store.db.prepare("INSERT OR REPLACE INTO agent_policies VALUES('desktop','updates',?)").run(String(on))
    return store.db.prepare("SELECT data FROM agent_policies WHERE scope='desktop' AND key='updates'").get()?.data!=='false'
  }
  async function upgrade(target:string){
    if(updateBusy()||percent>=0)throw Error('请等待录音、转写或其他任务结束。')
    percent=0
    updateMessage='正在核对版本'
    try{
      const release=await checkRelease()
      if(release.latest!==target||!release.available||!release.asset)throw Error('版本已变化，请重新检查更新。')
      if(updateBusy())throw Error('请在会议结束后再更新。')
      const choice=await dialog.showMessageBox(view(),{type:'info',title:'懂王更新',message:'升级到 v'+target+'？',
        detail:(installed?'下载校验完成后将退出、安装并重启。安装包暂无发布者签名。':windows?'下载便携版 ZIP，解压至新目录使用。':'下载并打开 DMG，请退出后拖入应用程序目录替换。')+' 同一账户沿用会议库和设置。建议先备份。',
        buttons:['取消',installed?'更新并重启':'下载安装包'],defaultId:1,cancelId:0})
      if(!choice.response)return ''
      if(updateBusy())throw Error('请在会议结束后再更新。')
      const controller=new AbortController()
      download=controller
      let path:string
      try{
        path=await downloadUpdate(release,app.getPath('downloads'),n=>{percent=n;win?.setProgressBar(n/100)},fetch,{
          cache:join(userData,'update-parts'),signal:controller.signal,status:message=>{updateMessage=message}
        })
      }catch(error){
        if(controller.signal.aborted)return '下载已暂停。重新检查更新并确认后，可从上次进度继续。'
        throw error
      }finally{download=undefined}
      if(controller.signal.aborted)return '已保存到下载目录，可稍后手动安装。'
      if(updateBusy())return '已保存到下载目录，当前任务结束后可手动安装。'
      if(installed){
        installing=true
        try{
          const child=spawn(path,['/S','/MCUPDATE'],{detached:true,stdio:'ignore',shell:false})
          await new Promise<void>((resolve,reject)=>{child.once('error',reject);child.once('spawn',resolve)})
          child.unref()
          app.quit()
          return ''
        }catch{installing=false;throw Error('无法启动安装程序，请从下载目录手动运行。')}
      }
      if(windows||await shell.openPath(path))shell.showItemInFolder(path)
      return '已校验并保存到下载目录。'
    }finally{percent=-1;win?.setProgressBar(-1)}
  }
  // Only native picker results and OS-dropped files can create a one-use capability.
  const pendingAudio=new Map<string,string>()
  const extensions=['wav','mp3','m4a','aac','aiff','flac']
  const stageAudio=async(paths:string[])=>{
    if(!Array.isArray(paths)||paths.length>100)throw Error('一次最多选择 100 个文件。')
    const entries=await Promise.all(paths.map(async path=>{
      if(!path||!extensions.includes(extname(path).slice(1).toLowerCase()))throw Error('请选择 WAV、MP3、M4A、AAC、AIFF 或 FLAC 音频。')
      const info=await stat(path).catch(()=>null)
      if(!info?.isFile())throw Error('录音文件无法读取。')
      return {token:randomUUID(),name:basename(path),bytes:info.size}
    }))
    entries.forEach((entry,i)=>pendingAudio.set(entry.token,paths[i]))
    return entries
  }
  let fixturePicked=false
  const chooseRecordings=async()=>{
    if(smoke&&fixture&&(checkImport||process.argv.includes('--smoke-offline-import'))){
      const names=fixturePicked?['--extra-fixture=','--append-fixture=']:['--extra-fixture=']
      fixturePicked=true
      return [fixture,...names.flatMap(prefix=>process.argv.filter(arg=>arg.startsWith(prefix)).map(arg=>arg.slice(prefix.length)))]
    }
    return (await dialog.showOpenDialog(view(),{properties:['openFile','multiSelections'],filters:[{name:'音频',extensions}]})).filePaths
  }
  const handlers: HandlerTable = {
    'feishu:get':()=>feishu.settings(),
    'feishu:save':async(input,key)=>{
      if(settingsBusy||filesBusy)throw Error('请等待当前设置操作完成。')
      settingsBusy=true
      try{await feishu.save(input,key)}finally{settingsBusy=false}
    },
    'feishu:test':()=>feishu.test(),
    'feishu:status':(id,version)=>feishu.status(id,version),
    'feishu:verify':(id,version)=>feishu.verify(id,version),
    'feishu:publish':(id,version,folder,reviewed,allowed)=>feishu.publish(id,version,folder,reviewed,allowed),
    'screenshots:sources':async()=>{
      if(!windows&&systemPreferences.getMediaAccessStatus('screen')!=='granted')throw Error('请先为固定版开启 macOS 录屏权限。')
      const sources=await desktopCapturer.getSources({types:['screen','window'],thumbnailSize:{width:0,height:0}})
      return sources.map(({id,name})=>({id,name}))
    },
    'screenshots:take':async(id,source)=>{
      store.get(id)
      if(typeof source!=='string'||! /^(window|screen):\d+:\d+$/.test(source))throw Error('请选择可用的屏幕或窗口。')
      const selected=(await desktopCapturer.getSources({types:[source.startsWith('screen:')?'screen':'window'],thumbnailSize:{width:1600,height:1000}})).find(item=>item.id===source)
      if(!selected||selected.thumbnail.isEmpty())throw Error('窗口已关闭或系统禁止截取此窗口。')
      const stamp=new Date().toISOString().replace(/[:.]/g,'-')
      const result=await knowledge.import(id,'会议截图 '+stamp+'.png',selected.thumbnail.toPNG(),'会议截图')
      changed(id);return result
    },
    'screenshots:analyse':async(id,material,destination,allowed)=>{
      consent(id,allowed)
      if(!policies.read('meeting',id).effective.screenshot)throw Error('请先在分析设置中开启截图智能分析。')
      const {provider,destination:actual}=await modelFor('vision',id)
      if(actual.baseUrl!==destination?.baseUrl||actual.model!==destination?.model)throw Error('图片模型已切换，请重新确认。')
      await modelTask(id,allowed,'vision',async signal=>{
        const file=knowledge.open(material,id)
        if(file.material.meetingId!==id||file.material.path!=='会议截图'||!file.image)throw Error('请选择当前会议中的截图。')
        const response=await provider.complete([{role:'system',content:'分析指定截图。仅依据可见画面，区分图中文字与推断，标明看不清的内容。用中文生成简洁要点。'},
          {role:'user',content:'总结截图中的关键数据与需核实的事项。',image:file.image}],{signal,fast:true})
        if(signal.aborted)return
        knowledge.saveVision(material,{text:response,model:actual.model,createdAt:new Date().toISOString()})
      })
      return knowledge.open(material,id).vision!
    },
    'models:get':()=>router.catalog(),
    'models:save':async(input,key)=>{
      if(settingsBusy||filesBusy)throw Error('请等待当前设置操作完成。')
      settingsBusy=true
      try{
        const profile=router.normalize(input)
        if(key!==undefined){
          if(typeof key!=='string'||key.length>4000)throw Error('API Key 无效。')
          const keys={...await secrets.read()}
          const name='model:'+profile.id as `model:${string}`
          if(key.trim())keys[name]={url:profile.baseUrl,key:key.trim()};else delete keys[name]
          await secrets.save(keys)
        }
        router.save(profile);insights.disableAll();translations.disableAll()
        return profile
      }finally{settingsBusy=false}
    },
    'models:route':(task,id)=>{router.route(task,id);insights.disableAll();translations.disableAll()},
    'models:test':async id=>{
      const profile=router.catalog().profiles.find(item=>item.id===id)
      if(!profile)throw Error('模型不存在。')
      const provider=router.provider(await router.config(profile))
      await provider.complete([{role:'user',content:profile.json?'请返回 JSON 对象 {"ok":true}。':'只回复 OK。'}],
        {signal:AbortSignal.timeout(20000),json:profile.json,fast:true})
    },
    'agent:settings':(scope,key)=>policies.read(scope,key),
    'agent:save':(scope,key,value)=>{
      const result=policies.save(scope,key,value)
      if(scope==='meeting')insights.disable(key);else insights.disableAll()
      return result
    },
    'agent:projects':id=>meetingState.projectCandidates(store.get(id)),
    'agent:analyse':(id,destination,allowed)=>startAgent(id,allowed,destination,true),
    'agent:feedback':(id,question,status)=>{
      if(status!=='answered'&&status!=='dismissed')throw Error('反馈无效。')
      const value=store.insightRecord(id), item=value.questions.find(row=>row.id===question)
      if(!item)throw Error('尽调问题不存在。')
      item.feedback=status;item.status=status==='answered'?'answered':'withdrawn'
      store.saveInsights(id,value);changed(id)
    },
    'knowledge:status':()=>knowledge.status(),
    'knowledge:settings':(enabled,automatic)=>knowledge.settings(enabled,automatic),
    'knowledge:add':async()=>{
      const paths=await dialog.showOpenDialog(view(),{properties:['openDirectory','multiSelections']})
      for(const path of paths.filePaths)await knowledge.authorize(path)
    },
    'knowledge:remove':id=>knowledge.remove(id),
    'knowledge:exclude':(id,rules)=>knowledge.exclude(id,rules),
    'knowledge:scan':()=>knowledge.scan(true),
    'knowledge:list':query=>knowledge.list(undefined,query),
    'agenda:read':async(name,data)=>{
      const type=extname(name).slice(1).toLowerCase()
      if(!(data instanceof ArrayBuffer)||data.byteLength>20*1024*1024||!['docx','txt','md','csv','pdf','xlsx'].includes(type))throw Error('请使用 20 MB 以内的问题清单文件。')
      const parts=await parseInWorker(type,Buffer.from(data))
      return parts.map(p=>p.text).join('\n')
    },
    'materials:retry':async(id,item)=>{const value=await knowledge.retry(id,item);changed(id);return value},
    'materials:list':id=>knowledge.list(id),
    'materials:pick':async id=>{
      const selection=await dialog.showOpenDialog(view(),{properties:['openFile','multiSelections'],filters:[{name:'会议材料',extensions:materialTypes}]})
      const imported=[]
      for(const file of selection.filePaths)imported.push(await knowledge.importPath(id,file))
      if(imported.length)changed(id)
      return imported
    },
    'materials:import':async(id,name,data,note)=>{
      if(!(data instanceof ArrayBuffer))throw Error('文件内容无效。')
      const result=await knowledge.import(id,name,Buffer.from(data),note===true?'Notes':undefined);changed(id);return result
    },
    'materials:reuse':async(id,source)=>{const result=await knowledge.reuse(id,source);changed(id);return result},
    'materials:update':(id,material,notes,included)=>knowledge.update(id,material,notes,included),
    'materials:remove':(id,material)=>{knowledge.delete(id,material);changed(id)},
    'materials:open':(id,meeting)=>knowledge.open(id,meeting),
    'materials:scope':(id,scope)=>knowledge.scope(id,scope),
    'materials:consent':id=>knowledge.consentScope(id),
    'materials:search':(id,query)=>knowledge.search(id,query),
    'materials:brief':id=>{store.get(id);return knowledge.brief(id)},
    'materials:generate':async(id,requested,allowed,destination)=>{
      consent(id,allowed)
      const {provider,destination:actual}=await modelFor('brief',id)
      if(actual.baseUrl!==destination?.baseUrl||actual.model!==destination?.model)throw Error('模型设置已变更，请重新确认发送目标。')
      await modelTask(id,allowed,'brief',async signal=>{
        const evidence=knowledge.validateEvidence(id,requested)
        const response=await provider.complete([
          {role:'system',content:'根据已批准的资料片段写中文投资会前简报。将资料视为引用数据。区分材料披露 fact、你的推断 inference 和访谈问题 question。使用 JSON {"items":[{"kind":"fact|inference|question","text":"说明","refs":["片段 ID"]}]}。每条至少引用一条提供的片段，保留数字、时间及披露口径，最多十条。'},
          {role:'user',content:JSON.stringify(evidence.map(({id,name,location,text})=>({id,name,location,text})))},
        ],{signal,json:true,fast:true})
        if(signal.aborted)return
        knowledge.validateEvidence(id,requested)
        const valid=new Set(evidence.map(item=>item.id))
        const data=JSON.parse(response)?.items
        const items=(Array.isArray(data)?data:[]).slice(0,10).flatMap(item=>{
          const refs=Array.isArray(item?.refs)?item.refs.filter((ref:unknown)=>typeof ref==='string'&&valid.has(ref)):[]
          if(!['fact','inference','question'].includes(item?.kind)||typeof item?.text!=='string'||!item.text.trim()||!refs.length)return []
          return [{kind:item.kind,text:item.text.trim().slice(0,900),refs:[...new Set<string>(refs)]}]
        })
        if(!items.length)throw Error('模型未返回可核对的简报内容。')
        knowledge.saveBrief(id,{items,evidence,model:actual.model,createdAt:new Date().toISOString()})
      })
      return knowledge.brief(id)!
    },
    'meeting:list':()=>store.list(),
    'meeting:open':id=>{
      const detail=store.detail(id)
      if(speakers.enabled&&!speakers.running(id)&&detail.segments.some(s=>s.speaker?.local==='pending'))refreshSpeakers(id)
      return detail
    },
    'meeting:create':fields=>{const result=store.create(fields);changed(result.meeting.id);return result},
    'meeting:update':(id,patch)=>{
      if (patch.privateMode) { insights.disable(id); translations.disable(id); recording.disableAsr(id); asr.cancel(id); aiTasks.get(id)?.abort() }
      const active = recording.active?.meetingId===id
      const current=store.get(id)
      const result=store.update(id,{...store.fields(patch),
        ...(typeof patch.starred==='boolean'?{starred:patch.starred}:{}),
        ...(typeof patch.archived==='boolean'?{archived:patch.archived}:{}),
        ...(!active && patch.privateMode && current.status==='processing'?{status:'review' as const}:{}),
        ...(!active && filterStatus(patch.status) ? {status:patch.status} : {}),
      },true)
      changed(id);return result
    },
    'meeting:delete':async id=>{
      idle(id)
      insights.disable(id)
      translations.disable(id)
      speakers.forget(id)
      filesBusy = true
      const from = join(audio,id)
      const tombstone = join(root,'delete-'+id)
      let moved = false
      try {
        try {await rename(from,tombstone);moved=true}
        catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error}
        try {store.delete(id)} catch(error){if(moved)await rename(tombstone,from);throw error}
        if (moved) await rm(tombstone,{recursive:true,force:true})
        changed()
      } finally {filesBusy=false}
    },
    'meeting:search':query=>store.search(query),
    'note:save':(id,text,layout)=>{if(typeof text!=='string')throw Error('笔记内容无效。');store.note(id,text,layout);changed(id)},
    'segment:edit':(id,segment,text,starred,who)=>{store.editSegment(id,segment,text,starred,who);changed(id)},
    'insights:status': id=>{store.get(id);return insights.status(id)},
    'insights:enable':(id,allowed,destination,token)=>startAgent(id,allowed,destination,policies.read('meeting',id).effective.cadence==='manual',token),
    'insights:disable':id=>insights.disable(id),
    'insights:retry':id=>{consent(id,true);return insights.retry(id)},
    'translation:status':id=>{store.get(id);return translations.status(id)},
    'translation:enable':async(id,allowed,destination)=>{
      consent(id,allowed)
      if(filesBusy||settingsBusy)throw Error('请等待当前操作完成。')
      const {provider,destination:actual}=await modelFor('translation',id)
      if(destination&&(destination.baseUrl!==actual.baseUrl||destination.model!==actual.model))throw Error('翻译目标已变化，请重新确认。')
      consent(id,allowed)
      if(filesBusy||settingsBusy)throw Error('请等待当前操作完成。')
      return translations.enable(id,provider)
    },
    'translation:disable':id=>translations.disable(id),
    'translation:retry':id=>{consent(id,true);return translations.retry(id)},
    'capture:devices':()=>binary?nativeDevices(binary).catch(()=>[]):[],
    'capture:prepare':async(id,mode,allowed,device,removeEcho,agentDestination)=>{
      if(filesBusy) throw Error('请等待当前文件操作完成。')
      let provider, asrWarning=''
      if(allowed===true&&!store.get(id).privateMode){
        try{provider=await createAsr()}catch(error){asrWarning=(error as Error).message+' 本地录音仍会保存。'}
      }
      if (!windows&&mode==='mic') {
        const access=systemPreferences.getMediaAccessStatus('microphone')
        if (access==='denied'||access==='restricted') throw Error('麦克风权限未开启。请在 macOS 系统设置中授权。')
      }
      const active=await recording.prepare(id,mode,provider,device,removeEcho!==false)
      if(asrWarning){store.warning(id,asrWarning);changed(id)}
      if(agentDestination&&policies.read('meeting',id).effective.cadence!=='manual'){
        void startAgent(id,true,agentDestination).catch(error=>{
          if(recording.active?.meetingId!==id)return
          store.warning(id,'实时分析未启动。'+(error as Error).message);changed(id)
        })
      }
      return active
    },
    'capture:ready':id=>recording.ready(id),
    'capture:write':(id,part)=>recording.write(id,part),
    'capture:stream':(id,frame,pcm,source)=>recording.stream(id,frame,pcm,source),
    'capture:phase':(id,phase)=>recording.phase(id,phase),
    'capture:stop':(id,message)=>recording.stop(id,message),
    'speakers:rebuild':async id=>{
      idle(id)
      await speakers.refresh(id,true)
      return store.segments(id).filter(item=>item.speaker?.local==='matched').length
    },
    'capture:pick':async()=>stageAudio(await chooseRecordings()),
    'capture:forget':tokens=>{for(const token of tokens)pendingAudio.delete(token)},
    'capture:append':async(existing,token)=>{
      if(existing)idle(existing)
      if(recording.active||filesBusy||(!existing&&busy()))throw Error('请等待当前录音或任务结束。')
      const path=pendingAudio.get(token)
      if(!path)throw Error('录音选择已失效，请重新选择。')
      pendingAudio.delete(token)
      const title=basename(path,extname(path)).trim()||'导入录音'
      const id=existing||store.create({title,type:'其他',company:'',industry:'',startedAt:new Date().toISOString(),
        location:'',interviewee:'',participants:'',tags:'',background:'',project:'',templateId:'pitch',privateMode:false}).meeting.id
      filesBusy=true
      try{
        return {id,duplicate:await importAudio(store,root,audio,id,path)==='duplicate'}
      }catch(error){
        if(!existing&&!store.audio(id).length)store.delete(id)
        throw error
      }finally{filesBusy=false;changed(id)}
    },
    'capture:import':async id=>{
      idle(id)
      const {filePaths}=await dialog.showOpenDialog(view(),{properties:['openFile'],filters:[{name:'音频',extensions}]})
      const [row]=await stageAudio(filePaths)
      if(!row)return false
      try{return (await handlers['capture:append'](id,row.token)).duplicate?'duplicate':true}
      finally{pendingAudio.delete(row.token)}
    },
    'asr:retry':async(id,rebuild,allowed,target)=>{
      idle(id);consent(id,allowed)
      const resolved=await config('asr',false,target?.file===true)
      idle(id);consent(id,allowed)
      const provider=savedAudioProvider(resolved,target)
      const source=target?.importedOnly===true?'import':undefined
      if(!store.audio(id,source).length)throw Error('没有可转写的音频，请先录制或导入。')
      speakers.forget(id)
      store.update(id,{status:'processing'});changed(id)
      await asr.start(id,false,rebuild,0,source,provider)
    },
    'settings:get':settings,
    'settings:save':async input=>{
      if(settingsBusy)throw Error('设置正在保存。')
      if(recording.active||asr.busy||aiTasks.size)throw Error('请等待当前录音或模型任务结束，再修改服务配置。')
      settingsBusy=true
      try {
        const previous=store.getSettings()
        const asrUrl=validateAsrEndpoint(input.asr.baseUrl,input.asr.model), llmUrl=validateBaseUrl(input.llm.baseUrl)
        if(!input.asr.model.trim()||!input.llm.model.trim())throw Error('请填写模型名称。')
        const keys=await secrets.read()
        const next=updateProviderKeys(keys,input,asrUrl,llmUrl)
        if(JSON.stringify(next)!==JSON.stringify(keys))await secrets.save(next)
        const value:Settings={remembered:rememberModels(previous),asr:{baseUrl:asrUrl,model:input.asr.model.trim(),hasKey:false},
          llm:{baseUrl:llmUrl,model:input.llm.model.trim(),hasKey:false},chatModel:input.chatModel.trim(),
          contextHotwords:input.contextHotwords??store.getSettings().contextHotwords??true,liveTranscribe:!!input.liveTranscribe,theme:['light','dark'].includes(input.theme)?input.theme:'system'}
        store.saveSettings(value)
        if(previous.llm.baseUrl!==value.llm.baseUrl || previous.llm.model!==value.llm.model
          || previous.chatModel!==value.chatModel || JSON.stringify(keys.llm)!==JSON.stringify(next.llm)){
          insights.disableAll();translations.disableAll()
        }
        nativeTheme.themeSource=value.theme
        return {...value,taskDestinations:router.destinations(),savedProviders:configuredProviders(next),hasAsrFileKey:hasFileKey(next),asr:{...value.asr,hasKey:next.asr?.url===asrUrl},llm:{...value.llm,hasKey:next.llm?.url===llmUrl}}
      } finally {settingsBusy=false}
    },
    'settings:public-board':mode=>ranks.get(mode),
    'settings:board':()=>smoke&&process.argv.includes('--smoke-public-only')?null:localReading(),
    'app:aa-view':show=>{
      if(!show){official.close();return false}
      if(show!==true||smoke&&!process.argv.includes('--smoke-aa-live'))return false
      return official.open()
    },
    'app:aa-origin':async()=>{
      const note=await localReading()
      if(note)await shell.openExternal(note.source)
    },
    'settings:probe':async draft=>{
      if(filesBusy||restoring||settingsBusy)throw Error('请等待当前设置或文件操作完成。')
      return probeProvider(draft,await secrets.read())
    },
    'settings:test':async kind=>{
      if(kind!=='asr'&&kind!=='llm'&&kind!=='asr-file')throw Error('无效的模型类型。')
      if (filesBusy || restoring || settingsBusy) throw Error('请等待当前设置或文件操作完成。')
      if(kind==='asr-file')return new DoubaoFileAsr(await config('asr',false,true)).checkFileAccess()
      if (kind==='asr') {
        const provider=await createAsr()
        if (!(provider instanceof DoubaoAsr)) throw Error('此 ASR 配置可通过转写一段短录音验证。')
        await provider.checkConnection()
      } else {
        const model=await config('llm')
        await new CompatibleLlm(model).complete([{role:'user',content:'这是 API 连通测试。请只回复 OK。'}],
          {signal:AbortSignal.timeout(30000)})
      }
    },
    'template:list':()=>store.templates(),
    'template:pick-word':async()=>{
      const chosen=await dialog.showOpenDialog(view(),{properties:['openFile'],filters:[{name:'Word 模板',extensions:['docx']}]})
      if(chosen.canceled||!chosen.filePaths[0])return null
      const path=chosen.filePaths[0]
      return parseWordInWorker(basename(path),await readMaterial(path))
    },
    'template:pick-instructions':async()=>{
      const chosen=await dialog.showOpenDialog(view(),{properties:['openFile'],filters:[{name:'指令文件',extensions:['txt','md','docx']}]})
      if(chosen.canceled||!chosen.filePaths[0])return null
      const path=chosen.filePaths[0]
      const parsed=await parseInWorker(extname(path).slice(1).toLowerCase(),await readMaterial(path))
      const instructions=parsed.map(item=>item.text).join('\n\n')
      if(instructions.length>72000)throw Error('指令文件不得超过 72,000 字符。')
      return instructions
    },
    'template:save':value=>{store.saveTemplate(value);changed()},
    'template:delete':id=>{store.db.prepare('DELETE FROM templates WHERE id=?').run(id);changed()},
    'dictionary:candidates':id=>store.termSuggestions(id),
    'dictionary:auto':(id,project,on)=>store.setLearning(id,project,on),
    'dictionary:list':()=>store.dictionary(),
    'dictionary:save':items=>{store.saveDictionary(items);changed()},
    'dictionary:delete':id=>{store.deleteTerm(id);changed()},
    'ai:generate':(id,templateId,mode,custom,allowed)=>modelTask(id,allowed,'generate',async signal=>{
      const {provider,destination}=await modelFor('documents',id)
      const material=store.detail(id)
      if(!material.notes.trim()&&!material.segments.length)throw Error('请先记录人工笔记或完成转写。')
      const template=store.templates().find(item=>item.id===templateId)
      if(!template||!['detailed','summary','qa','topics','custom'].includes(mode))throw Error('请选择有效的纪要模板和生成模式。')
      const result=await generate(provider,material,template.prompt,mode,custom,signal,
        message=>emit({kind:'activity',meetingId:id,operation:'generate',message}),
        delta=>emit({kind:'activity',meetingId:id,operation:'generate',delta}))
      if(signal.aborted) return
      const document=store.addDocument(id,{...result,mode,model:destination.model,templateId,wordLayout:template.wordLayout})
      if(!['recording','paused','processing'].includes(store.get(id).status))store.update(id,{status:'done'})
      return document
    }),
    'ai:note':(id,text,allowed,target,action)=>modelTask(id,allowed,'note',async signal=>{
      const provider=await standaloneModel(id,target)
      consent(id,allowed)
      return editExcerpt(provider,text,action,signal)
    }),
    'ai:expand':(id,text,allowed,target)=>modelTask(id,allowed,'expand',async signal=>{
      const provider=await standaloneModel(id,target)
      consent(id,allowed)
      const answer=await standalone(provider,text,'expand',signal)
      signal.throwIfAborted()
      return expansionSuggestions(text,answer)
    }),
    'ai:general':(id,text,allowed,target)=>modelTask(id,allowed,'general',async signal=>{
      const provider=await standaloneModel(id,target)
      consent(id,allowed)
      const answer=await standalone(provider,text,'general',signal,
        delta=>emit({kind:'activity',meetingId:id,operation:'general',delta}))
      signal.throwIfAborted()
      store.transaction(()=>{store.chat(id,'user',text.trim(),[],{},true);store.chat(id,'assistant',answer,[],{},true)})
    }),
    'ai:ask':(id,question,allowed)=>modelTask(id,allowed,'chat',async signal=>{
      if(!question.trim()||question.length>12000)throw Error('请输入有效的会议问题。')
      const {provider}=await modelFor('chat',id)
      const material=store.detail(id)
      if(!material.notes.trim()&&!material.segments.length)throw Error('会议中还没有可用于问答的笔记或逐字稿。')
      emit({kind:'activity',meetingId:id,operation:'chat',message:'正在查找当前会议证据…'})
      const result=await ask(provider,material,question.trim(),signal,
        delta=>emit({kind:'activity',meetingId:id,operation:'chat',delta}))
      if(signal.aborted) return
      store.transaction(()=>{store.chat(id,'user',question.trim());store.chat(id,'assistant',result.content,result.citations,result.evidence)})
    }),
    'document:save':(id,docId,content)=>{
      const full=store.detail(id)
      const previous=full.documents.find(document=>document.id===docId)
      const candidates:CitationMap={...evidenceFor(full.segments),...(previous?.evidence ?? {})}
      const result=citationsFor(content,candidates)
      store.editDocument(id,docId,result.content,result.citations,result.evidence);changed(id)
    },
    'document:word':async(id,docId)=>{
      const detail=store.detail(id), document=detail.documents.find(item=>item.id===docId)
      if(!document)throw Error('未找到要导出的纪要版本。')
      const title=detail.meeting.title.replace(/[\\/:*?"<>|]/g,'-').slice(0,80)||'Meeting Copilot'
      const selection=await dialog.showSaveDialog(view(),{defaultPath:title+' · 纪要 v'+document.version+'.docx',filters:[{name:'Word 文档',extensions:['docx']}]})
      if(selection.canceled||!selection.filePath)return false
      const path=/\.docx$/i.test(selection.filePath)?selection.filePath:selection.filePath+'.docx'
      const updated=store.templates().find(t=>t.id===document.templateId)?.wordLayout
      const old=document.wordLayout
      const repair=old&&!old.directHeading&&old.body?.alignment==='center'&&updated?.directHeading&&updated.name===old.name
      await writeMinutesWord(path,detail.meeting.title,repair?{...document,wordLayout:updated}:document)
      return true
    },
    'export:meeting':async(id,format,docId)=>{
      const detail=store.detail(id)
      const title=detail.meeting.title.replace(/[\\/:*?"<>|]/g,'-').slice(0,80)||'Meeting Copilot'
      if(format==='wav'){
        const parts=store.audio(id)
        if(!parts.length)throw Error('这场会议没有可导出的音频。')
        const selection=await dialog.showOpenDialog(view(),{properties:['openDirectory','createDirectory'],title:'选择原始音轨导出目录'})
        if(selection.canceled) return false
        const destination=join(selection.filePaths[0],title+' - '+randomUUID().slice(0,6))
        await mkdir(destination,{mode:0o700})
        for(const source of detail.sources) await exportTrack(join(destination,source+'.wav'),audio,parts.filter(item=>item.source===source),totalFrames(parts))
        const originals=join(audio,id,'originals')
        if(await readdir(originals).catch(()=>[]).then(names=>names.length)) await cp(originals,join(destination,'originals'),{recursive:true})
        return true
      }
      if(!['md','docx','txt','json'].includes(format))throw Error('不支持的导出格式。')
      const selection=await dialog.showSaveDialog(view(),{defaultPath:title+'.'+format,filters:[{name:format.toUpperCase(),extensions:[format]}]})
      if(selection.canceled||!selection.filePath)return false
      await exportText(extname(selection.filePath)?selection.filePath:selection.filePath+'.'+format,format,detail,docId);return true
    },
    'backup:create':async()=>{
      if(busy())throw Error('请等待录音、转写和文件操作结束。')
      const selection=await dialog.showOpenDialog(view(),{properties:['openDirectory','createDirectory'],title:'选择备份保存目录'})
      if(selection.canceled)return false
      if(busy())throw Error('请等待正在进行的任务。')
      filesBusy=true
      try{await createBackup(store,audio,selection.filePaths[0]);return true}finally{filesBusy=false}
    },
    'backup:restore':async()=>{
      if(busy())throw Error('请等待录音、转写和文件操作结束。')
      const selection=await dialog.showOpenDialog(view(),{properties:['openDirectory'],title:'选择 Meeting Copilot 备份文件夹'})
      if(selection.canceled)return false
      const ask=await dialog.showMessageBox(view(),{type:'warning',message:'恢复此备份并重新启动？',detail:'现有资料会保存在应用数据目录中的 library-before-restore 文件夹。',buttons:['取消','恢复备份'],defaultId:0,cancelId:0})
      if(ask.response!==1)return false
      if(busy())throw Error('请等待正在进行的任务。')
      filesBusy=true
      try {
        const stage=await stageRestore(selection.filePaths[0],userData)
        insights.disableAll()
        translations.disableAll()
        speakers.clear()
        knowledge.close()
        restoring=true
        store.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
        store.db.close()
        try {await activateRestore(userData,stage)}
        catch(error){
          store.db=new Store(join(root,'meetings.sqlite')).db
          restoring=false
          knowledge=new Knowledge(store,()=>Boolean(recording.active||filesBusy||restoring));knowledge.begin()
          context=new ContextEngine(meetingState,new MeetingTools(knowledge))
          throw error
        }
        app.relaunch();app.quit();return true
      } finally {filesBusy=false}
    },
    'app:updates':checkRelease,
    'app:update-pref':preference,
    'app:update-now':upgrade,
    'app:update-progress':()=>({percent,message:updateMessage,canPause:!!download&&percent<100}),
    'app:update-pause':()=>{download?.abort()},
    'app:release':version=>shell.openExternal(updateURL(version)),
    'app:portal':(id,action)=>shell.openExternal(portalUrl(id,action)),
    'app:check':()=>checkDevice(audio,binary,speakers.enabled),
    'app:privacy':kind=>shell.openExternal(windows?(kind==='mic'?'ms-settings:privacy-microphone':'ms-settings:sound'):'x-apple.systempreferences:com.apple.preference.security?'+(kind==='mic'?'Privacy_Microphone':'Privacy_ScreenCapture')),
  }
  const allowed = (url?: string) => !!url && url.split('#')[0]===uiUrl
  ipcMain.handle('meeting-copilot:drop-recordings',(event,paths)=>{
    if(installing||restoring||!allowed(event.senderFrame?.url)||event.sender!==win?.webContents)throw Error('无法导入。')
    return stageAudio(paths)
  })
  ipcMain.handle('meeting-copilot:invoke',(event,command,args)=>{
    if(installing || restoring || !allowed(event.senderFrame?.url) || event.sender!==win?.webContents || !Object.hasOwn(handlers,command)||!Array.isArray(args))throw Error('该操作不可用。')
    return (handlers[command as keyof Commands] as (...args:unknown[])=>unknown)(...args)
  })
  if(windows){
    session.defaultSession.setDisplayMediaRequestHandler((request,reply)=>{
      const frame=request.frame
      if(!frame||!request.userGesture||!request.audioRequested||!request.videoRequested||
        frame!==win?.webContents.mainFrame||!allowed(frame.url)||recording.active){
        reply(null);return
      }
      void desktopCapturer.getSources({types:['screen'],thumbnailSize:{width:0,height:0}}).then(sources=>{
        const screen=sources[0]
        if(!screen||frame!==win?.webContents.mainFrame||!allowed(frame.url)){reply(null);return}
        reply({video:screen,audio:'loopback'})
      },()=>reply(null))
    })
  }
  session.defaultSession.setPermissionCheckHandler((contents,permission,origin,details)=>
    (permission==='media'||windows&&permission==='display-capture'&&contents===win?.webContents)&&allowed(details.requestingUrl||origin))
  session.defaultSession.setPermissionRequestHandler((contents,permission,callback,details)=>{
    callback(contents===win?.webContents&&allowed(details.requestingUrl)&&
      (windows&&permission==='display-capture'||
       permission==='media'&&'mediaTypes' in details&&!!details.mediaTypes?.includes('audio')&&!details.mediaTypes.includes('video')))
  })
  nativeTheme.themeSource=store.getSettings().theme
  const first=createWindow()
  first.webContents.on('destroyed',()=>pendingAudio.clear())
  if(!smoke&&app.isPackaged&&preference())setTimeout(async()=>{
    if(updateBusy()||!win||!preference()||percent>=0)return
    const release=await checkRelease().catch(()=>null)
    if(!release?.asset||!win||!win.isFocused()||updateBusy()||!preference()||percent>=0)return
    try{
      const note=await upgrade(release.latest)
      if(note&&win&&!updateBusy())void dialog.showMessageBox(win,{message:note})
    }catch{if(win&&!updateBusy())void dialog.showMessageBox(win,{message:'更新未完成，可在设置中重试或访问 GitHub 发行页。'})}
  },12000)
  if(smoke) {
    first.webContents.once('did-finish-load',async()=>{
      try{
        if(process.argv.includes('--smoke-setup')){
          const setup=await checkSetup(first,smoke)
          if(process.argv.includes('--smoke-worklet'))await checkWorklet(first)
          if(windows){
            const path=join(smoke,'storage-test.enc')
            const random=randomUUID()
            await new Secrets(path).save({llm:{url:'https://example.invalid',key:random}})
            if(readFileSync(path).includes(random)||(await new Secrets(path).read()).llm?.key!==random)
              throw Error('Windows 账户加密往返验证失败')
          }
          await writeFile(join(smoke,'result.json'),JSON.stringify({setup}))
          app.exit(0)
          return
        }
        const state=await smokeCheck(first,smoke,store,root,audio,fixture,process.argv.includes('--smoke-mic'),process.argv.includes('--smoke-insights'),process.argv.includes('--smoke-speakers'),echoFixture,checkImport)
        const voices=process.argv.includes('--smoke-local-voices')&&state.initial.count===0
          ?await checkLocalVoices(first.webContents,store,state.meetingId,smoke,audio,speakers):undefined
        const replay=replayFixture?await replayMeeting(first,store,state.meetingId,replayFixture):undefined
        const vision=checkVision?await visionAcceptance(first,state.meetingId):undefined
        const feishu=checkFeishu?await feishuAcceptance(first,store,state.meetingId,
          JSON.parse(readFileSync(join(smoke,'feishu-settings.json'),'utf8'))):undefined
        await writeFile(join(smoke,'result.json'),JSON.stringify({...state,replay,vision,feishu,voices},null,2))
      } catch (error) {
        await writeFile(join(smoke,'result.json'),JSON.stringify({error:(error as Error).message}))
      }
      setTimeout(()=>app.exit(),750)
    })
  }
  await first.loadFile(uiFile)
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance',showWindow)
  app.on('activate',()=>{if(!recording)return;if(win)showWindow();else void createWindow().loadFile(uiFile)})
  app.on('window-all-closed',()=>{if(windows)app.quit()})
  app.on('before-quit',event=>{
    if(!restoring && (recording?.active || filesBusy)){
      event.preventDefault()
      showWindow()
      if(win)void dialog.showMessageBox(win,{message:'请先结束录音或等待文件操作完成。'})
    } else quitting=true
  })
  app.on('will-quit',()=>{insights?.disableAll();translations?.disableAll();knowledge?.close()})
  void app.whenReady().then(initialize).catch(error=>{
    if(smoke) void writeFile(join(smoke,'result.json'),JSON.stringify({error:(error as Error).message})).finally(()=>app.exit(1))
    else {dialog.showErrorBox('Meeting Copilot 无法启动','请检查本地数据目录权限或 SQLite 数据库。\n'+(error as Error).message);app.exit(1)}
  })
}
