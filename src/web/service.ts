import { rememberModels } from '../shared/provider-catalog.ts'
import { publicBoard } from '../main/public-board.ts'
import { localReading } from '../main/aa-board.ts'
import { probeProvider } from '../main/provider-probe.ts'
import { configuredProviders, hasFileKey, providerKey, updateProviderKeys, type ProviderKind, type ProviderKeys } from '../main/provider-keys.ts'
import { createReadStream } from 'node:fs'
import { chmod, copyFile, cp, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { DatabaseSync, backup } from 'node:sqlite'
import { join, basename, extname } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import type { AppEvent, CitationMap, Commands, Settings } from '../shared/types.ts'
import { doubao } from '../shared/provider-presets.ts'
import { Store } from '../main/database.ts'
import { chunkPath, exportTrack, safeId, totalFrames } from '../main/audio.ts'
import { Recording } from '../main/recording.ts'
import { AsrJobs } from '../main/asr.ts'
import { InsightSessions } from '../main/insights.ts'
import { TranslationSessions } from '../main/translation.ts'
import { CompatibleAsr, CompatibleLlm, validateAsrEndpoint, validateBaseUrl } from '../main/providers.ts'
import { DoubaoFileAsr, savedAudioProvider } from '../main/doubao-file.ts'
import { DoubaoAsr } from '../main/doubao.ts'
import { expansionSuggestions } from '../shared/diligence.ts'
import { ask, editExcerpt, standalone, citationsFor, evidenceFor, generate } from '../main/ai.ts'
import { exportText } from '../main/exports.ts'
import { activateRestore, clearImportedFolderAccess, createBackup, importAudio, stageRestore } from '../main/files.ts'

type Credentials=ProviderKeys
const zip=promisify(execFile)
type Download={path:string;name:string;directory:string;expires:number}
type Restore={directory:string;owner:string;expires:number}
export const marker='meeting-copilot-backup.json'

class LocalCredentials {
  constructor(private file:string){}
  async read():Promise<Credentials>{
    try{return JSON.parse(await readFile(this.file,'utf8'))}
    catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return {};throw Error('本机 API Key 配置不可读。')}
  }
  async save(value:Credentials) {
    const staging=this.file+'.part'
    await writeFile(staging,JSON.stringify(value),{mode:0o600})
    await chmod(staging,0o600)
    await rename(staging,this.file)
  }
}

export async function webService(userData:string,store:Store,desktop:string,publish:(event:AppEvent)=>void){
  const root=join(userData,'library')
  const audio=join(root,'audio')
  const keys=new LocalCredentials(join(userData,'provider-keys.json'))
  let filesBusy=false, settingsBusy=false, restoring=false
  const downloads=new Map<string,Download>()
  const restores=new Map<string,Restore>()
  const aiTasks=new Map<string,AbortController>()
  const emit=(event:AppEvent)=>{
    publish(event)
    if(event.kind==='capture'&&event.stopped){clearTimeout(lease);owner=undefined}
    if(event.kind==='changed'&&event.meetingId){insights.notify(event.meetingId);translations.notify(event.meetingId)}
  }
  const changed=(id?:string)=>emit({kind:'changed',meetingId:id})
  const settings = async ():Promise<Settings> => {
    const value = store.getSettings()
    const savedKeys=await keys.read()
    const hasKey=(kind:ProviderKind)=>savedKeys[kind]?.url===value[kind].baseUrl && !!savedKeys[kind]?.key
    return {...value,savedProviders:configuredProviders(savedKeys),hasAsrFileKey:hasFileKey(savedKeys),asr:{...value.asr,hasKey:hasKey('asr')},llm:{...value.llm,hasKey:hasKey('llm')}}
  }
  const config = async (kind:ProviderKind, chat = false, file = false) => {
    const saved = store.getSettings()
    const {baseUrl,model} = saved[kind]
    const endpoint = kind==='asr' ? validateAsrEndpoint(baseUrl,model) : validateBaseUrl(baseUrl)
    const key = providerKey(await keys.read(),kind,endpoint,file)
    if (!model.trim()) throw Error('请先在设置中配置模型名称。')
    if (!key && !['localhost','127.0.0.1','[::1]'].includes(new URL(endpoint).hostname)) throw Error('请先在设置中配置 '+kind.toUpperCase()+' API Key。')
    return {baseUrl:endpoint,model:chat && saved.chatModel.trim() || model,key}
  }
  const createAsr = async () => {
    const resolved = await config('asr')
    return resolved.baseUrl===doubao.baseUrl ? new DoubaoAsr(resolved) : new CompatibleAsr(resolved)
  }
  const insights=new InsightSessions(store,emit)
  const translations=new TranslationSessions(store,emit)
  const asr=new AsrJobs(store,audio,createAsr,emit)
  const recording=new Recording(store,audio,null,asr,emit,()=>{})
  const busy = () => Boolean(recording.active || filesBusy || aiTasks.size || asr.busy)
  const idle = (id:string) => {
    store.get(id)
    if (recording.active?.meetingId===id || asr.isRunning(id) || aiTasks.has(id) || filesBusy) throw Error('请先结束此会议正在进行的录音或模型任务。')
  }
  const standaloneModel=async(id:string,target:import('../shared/types.ts').ModelDestination)=>{
    const destination=await config('llm',true)
    const provider=new CompatibleLlm(destination)
    if(target?.model!==destination.model||target.baseUrl!==destination.baseUrl)throw Error('问答模型已变更，请刷新并重新确认发送目标。')
    return provider
  }
  const consent = (id:string, allowed:boolean) => {
    if (allowed!==true || store.get(id).privateMode) throw Error('当前会议未授权外部模型调用。')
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
  const ranks=publicBoard(userData,{busy})
  const handlers: Omit<HandlerTable,keyof import('../shared/types.ts').DesktopMaterialCommands|keyof import('../shared/types.ts').AgentPolicyCommands|keyof import('../shared/types.ts').ModelCommands|keyof import('../shared/types.ts').FeishuCommands|keyof import('../shared/types.ts').DesktopDocumentCommands|'capture:import'|'backup:restore'|'app:privacy'|'backup:create'|'export:meeting'> = {
    'meeting:list':()=>store.list(),
    'meeting:open':id=>store.detail(id),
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
    'insights:enable':async(id,allowed)=>{
      consent(id,allowed)
      if(filesBusy || settingsBusy)throw Error('请等待当前操作完成。')
      const model=await config('llm',true)
      consent(id,allowed)
      return insights.enable(id,new CompatibleLlm(model))
    },
    'insights:disable':id=>insights.disable(id),
    'insights:retry':id=>{consent(id,true);return insights.retry(id)},
    'translation:status':id=>{store.get(id);return translations.status(id)},
    'translation:enable':async(id,allowed)=>{
      consent(id,allowed)
      if(filesBusy||settingsBusy)throw Error('请等待当前操作完成。')
      const model=await config('llm',true)
      consent(id,allowed)
      if(filesBusy||settingsBusy)throw Error('请等待当前操作完成。')
      return translations.enable(id,new CompatibleLlm(model))
    },
    'translation:disable':id=>translations.disable(id),
    'translation:retry':id=>{consent(id,true);return translations.retry(id)},
    'capture:devices':()=>[],
    'capture:prepare':async(id,mode,allowed,device)=>{
      if(filesBusy) throw Error('请等待当前文件操作完成。')
      const provider = allowed===true && !store.get(id).privateMode ? await createAsr() : undefined
      return recording.prepare(id,mode,provider,device)
    },
    'capture:ready':id=>recording.ready(id),
    'capture:write':(id,part)=>recording.write(id,part),
    'capture:stream':(id,frame,pcm,source)=>recording.stream(id,frame,pcm,source),
    'capture:phase':(id,phase)=>recording.phase(id,phase),
    'capture:stop':(id,message)=>recording.stop(id,message),
    'asr:retry':async(id,rebuild,allowed,target)=>{
      idle(id);consent(id,allowed)
      const resolved=await config('asr',false,target?.file===true)
      idle(id);consent(id,allowed)
      const provider=savedAudioProvider(resolved,target)
      const source=target?.importedOnly===true?'import':undefined
      if(!store.audio(id,source).length)throw Error('没有可转写的音频，请先录制或导入。')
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
        const savedKeys=await keys.read()
        const next=updateProviderKeys(savedKeys,input,asrUrl,llmUrl)
        if(JSON.stringify(next)!==JSON.stringify(savedKeys))await keys.save(next)
        const value:Settings={remembered:rememberModels(previous),asr:{baseUrl:asrUrl,model:input.asr.model.trim(),hasKey:false},
          llm:{baseUrl:llmUrl,model:input.llm.model.trim(),hasKey:false},chatModel:input.chatModel.trim(),
          contextHotwords:input.contextHotwords??store.getSettings().contextHotwords??true,liveTranscribe:!!input.liveTranscribe,theme:['light','dark'].includes(input.theme)?input.theme:'system'}
        store.saveSettings(value)
        if(previous.llm.baseUrl!==value.llm.baseUrl || previous.llm.model!==value.llm.model
          || previous.chatModel!==value.chatModel || JSON.stringify(savedKeys.llm)!==JSON.stringify(next.llm)){
          insights.disableAll();translations.disableAll()
        }
        return {...value,savedProviders:configuredProviders(next),hasAsrFileKey:hasFileKey(next),asr:{...value.asr,hasKey:next.asr?.url===asrUrl},llm:{...value.llm,hasKey:next.llm?.url===llmUrl}}
      } finally {settingsBusy=false}
    },
    'settings:public-board':mode=>ranks.get(mode),
    'settings:board':()=>localReading(),
    'settings:probe':async draft=>{
      if(filesBusy||restoring||settingsBusy)throw Error('请等待当前设置或文件操作完成。')
      return probeProvider(draft,await keys.read())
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
    'template:save':value=>{store.saveTemplate(value);changed()},
    'template:delete':id=>{store.db.prepare('DELETE FROM templates WHERE id=?').run(id);changed()},
    'dictionary:candidates':id=>store.termSuggestions(id),
    'dictionary:auto':(id,project,on)=>store.setLearning(id,project,on),
    'dictionary:list':()=>store.dictionary(),
    'dictionary:save':items=>{store.saveDictionary(items);changed()},
    'dictionary:delete':id=>{store.deleteTerm(id);changed()},
    'ai:generate':(id,templateId,mode,custom,allowed)=>modelTask(id,allowed,'generate',async signal=>{
      const options=await config('llm')
      const material=store.detail(id)
      if(!material.notes.trim()&&!material.segments.length)throw Error('请先记录人工笔记或完成转写。')
      const template=store.templates().find(item=>item.id===templateId)
      if(!template||!['detailed','summary','qa','topics','custom'].includes(mode))throw Error('请选择有效的纪要模板和生成模式。')
      const result=await generate(new CompatibleLlm(options),material,template.prompt,mode,custom,signal,
        message=>emit({kind:'activity',meetingId:id,operation:'generate',message}),
        delta=>emit({kind:'activity',meetingId:id,operation:'generate',delta}))
      if(signal.aborted) return
      const document=store.addDocument(id,{...result,mode,model:options.model,templateId,wordLayout:template.wordLayout})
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
      const options=await config('llm',true)
      const material=store.detail(id)
      if(!material.notes.trim()&&!material.segments.length)throw Error('会议中还没有可用于问答的笔记或逐字稿。')
      emit({kind:'activity',meetingId:id,operation:'chat',message:'正在查找当前会议证据…'})
      const result=await ask(new CompatibleLlm(options),material,question.trim(),signal,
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
  }
  let owner:string|undefined
  let lease:ReturnType<typeof setTimeout>|undefined
  const guarded=new Set(['capture:ready','capture:write','capture:stream','capture:phase','capture:stop','web:capture-heartbeat'])
  const renew=()=>{
    clearTimeout(lease)
    lease=setTimeout(()=>{
      const active=recording.active
      if(active)void recording.stop(active.meetingId,'浏览器页面已离开，之前保存的录音可回听。').catch(()=>{})
      owner=undefined
    },30000)
    lease.unref()
  }
  const temp=()=>mkdtemp(join(userData,'temporary-'))
  const remove=(dir:string)=>rm(dir,{recursive:true,force:true}).catch(()=>{})
  const addDownload=(file:string,name:string,dir:string)=>{
    const ticket=randomUUID()
    downloads.set(ticket,{path:file,name,directory:dir,expires:Date.now()+600000})
    return ticket
  }
  async function makeExport(id:string,format:string,document?:string) {
    const detail=store.detail(id)
    const title=detail.meeting.title.replace(/[\\/:*?"<>|\r\n]/g,'-').slice(0,80)||'Meeting Copilot'
    const dir=await temp()
    try{
      if(format==='wav'){
        const chunks=store.audio(id)
        if(!chunks.length)throw Error('这场会议没有可导出的音频。')
        const folder=join(dir,'audio')
        await mkdir(folder)
        for(const source of detail.sources){
          await exportTrack(join(folder,source+'.wav'),audio,chunks.filter(part=>part.source===source),totalFrames(chunks))
        }
        await cp(join(audio,id,'originals'),join(folder,'originals'),{recursive:true}).catch(error=>{
          if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error
        })
        const output=join(dir,'tracks.zip')
        await zip('/usr/bin/zip',['-q','-r',output,'audio'],{cwd:dir})
        return addDownload(output,title+'-音轨.zip',dir)
      }
      if(format!=='md'&&format!=='json'&&format!=='txt'&&format!=='docx')throw Error('该导出格式不可用。')
      const output=join(dir,'export.'+format)
      await exportText(output,format,detail,document)
      return addDownload(output,title+'.'+format,dir)
    }catch(error){await remove(dir);throw error}
  }
  async function makeBackup() {
    if(busy())throw Error('请先结束录音或文件操作。')
    filesBusy=true
    const dir=await temp().catch(error=>{filesBusy=false;throw error})
    try {
      await createBackup(store,audio,dir)
      const [folder]=await readdir(dir)
      const file=join(dir,'backup.zip')
      await zip('/usr/bin/zip',['-q','-r',file,folder],{cwd:dir})
      return addDownload(file,'Meeting Copilot Web 备份.zip',dir)
    }catch(error){await remove(dir);throw error}
    finally{filesBusy=false}
  }
  async function replaceLibrary(source:string) {
    const stage=await stageRestore(source,userData)
    insights.disableAll()
    translations.disableAll()
    restoring=true
    try {
      store.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
      store.db.close()
      try{await activateRestore(userData,stage)}
      finally{store.db=new Store(join(root,'meetings.sqlite')).db}
      changed()
    }finally{restoring=false}
  }
  async function importDesktop() {
    if(busy())throw Error('请先结束正在进行的操作。')
    if(store.list().length)throw Error('网页资料库已有会议。请保留现有资料；桌面资料只能复制到空白资料库。')
    filesBusy=true
    const dir=await mkdtemp(join(tmpdir(),'mc-desktop-import-')).catch(error=>{filesBusy=false;throw error})
    try {
      const path=join(desktop,'meetings.sqlite')
      if(!await stat(path).catch(()=>null))throw Error('这台 Mac 没有可导入的桌面版资料。')
      const input=new DatabaseSync(path,{readOnly:true})
      try{
        const active=input.prepare("SELECT 1 FROM meetings WHERE json_extract(data,'$.status') IN ('recording','paused','processing') LIMIT 1").get()
        if(active)throw Error('请先结束桌面版的录音或转写。')
        await backup(input,join(dir,'meetings.sqlite'))
      }finally{input.close()}
      const capture=new Store(join(dir,'meetings.sqlite'))
      try{
        clearImportedFolderAccess(capture.db)
        await mkdir(join(dir,'audio'))
        for(const meeting of capture.list()){
          if(!safeId(meeting.id))throw Error('桌面资料含无效的会议标识。')
          if(['recording','paused','processing'].includes(meeting.status))throw Error('请先结束桌面版的录音或转写。')
          for(const chunk of capture.audio(meeting.id)){
            if(!['mic','system','import'].includes(chunk.source))throw Error('桌面资料含无效的音轨。')
            await mkdir(join(dir,'audio',meeting.id,chunk.source),{recursive:true,mode:0o700})
            await copyFile(chunkPath(join(desktop,'audio'),chunk),chunkPath(join(dir,'audio'),chunk))
          }
          await cp(join(desktop,'audio',meeting.id,'originals'),join(dir,'audio',meeting.id,'originals'),{recursive:true}).catch(error=>{
            if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error
          })
        }
      }finally{capture.db.close()}
      await writeFile(join(dir,marker),'{"version":1}',{mode:0o600})
      await replaceLibrary(dir)
      return true
    }finally{await remove(dir);filesBusy=false}
  }

  const expiry=setInterval(()=>{
    for(const [id,item] of downloads)if(item.expires<Date.now()){downloads.delete(id);void remove(item.directory)}
    for(const [id,item] of restores)if(item.expires<Date.now()){restores.delete(id);void remove(item.directory)}
  },30000)
  expiry.unref()
  return {
    get restoring(){return restoring},
    audio,store,
    async invoke(command:string,args:unknown[],clientId:string) {
      if(restoring)throw Error('正在恢复资料，请稍后再试。')
      if(guarded.has(command)){
        if(owner!==clientId || recording.active?.meetingId!==args[0])throw Error('这场录音由另一个浏览器页面控制。')
        renew()
      }
      if(command==='web:capture-heartbeat')return
      if(command==='capture:prepare'){
        if(owner || recording.active)throw Error('已有一场会议正在录音，请切回开始录音的页面。')
        owner=clientId
        try{
          const state=await handlers['capture:prepare'](...args as Commands['capture:prepare']['a'])
          renew()
          return state
        }catch(error){owner=undefined;throw error}
      }
      if(command==='capture:stop'){
        try{return await handlers['capture:stop'](...args as Commands['capture:stop']['a'])}
        finally{clearTimeout(lease);owner=undefined}
      }
      if(command==='web:import-desktop')return importDesktop()
      if(command==='export:meeting')return makeExport(...args as Commands['export:meeting']['a'])
      if(command==='backup:create')return makeBackup()
      if(command==='web:restore-begin'){
        if(busy())throw Error('请先结束当前录音或文件操作。')
        const ticket=randomUUID()
        const directory=await mkdtemp(join(tmpdir(),'mc-web-restore-'))
        await mkdir(join(directory,'audio'))
        restores.set(ticket,{owner:clientId,directory,expires:Date.now()+1800000})
        return ticket
      }
      if(command==='web:restore-finish'||command==='web:restore-cancel'){
        const ticket=String(args[0])
        const item=restores.get(ticket)
        if(item?.owner!==clientId)throw Error('恢复请求已过期。')
        if(command==='web:restore-finish'&&busy())throw Error('请先结束正在进行的操作，再恢复备份。')
        restores.delete(ticket)
        if(command==='web:restore-cancel'){await remove(item.directory);return}
        filesBusy=true
        try{await replaceLibrary(item.directory);return true}
        finally{filesBusy=false;await remove(item.directory)}
      }
      if(Object.hasOwn(handlers,command))return (handlers[command as keyof typeof handlers] as (...args:unknown[])=>unknown)(...args)
      throw Error('该操作在网页版本中不可用。')
    },
    async importRecording(id:string,upload:(file:string)=>Promise<void>,filename:string) {
      idle(id)
      const format=extname(filename).toLowerCase()
      if(!['.wav','.mp3','.m4a','.aac','.aiff','.flac'].includes(format))throw Error('不支持此录音格式。')
      filesBusy=true
      const dir=await temp().catch(error=>{filesBusy=false;throw error})
      try{
        const output=join(dir,basename(filename).replace(/[\u0000-\u001f]/g,'-').slice(-160))
        await upload(output)
        return await importAudio(store,root,audio,id,output)
      }finally{await remove(dir);filesBusy=false;changed(id)}
    },
    restorePath(ticket:string,clientId:string,name:string) {
      const item=restores.get(ticket)
      if(item?.owner!==clientId)throw Error('恢复请求已过期。')
      const parts=name.split('/')
      const [kind,id,source,file]=parts
      const dataFile=parts.length===1 && (kind===marker||kind==='meetings.sqlite')
      const audioFile=parts.length===4 && kind==='audio' && safeId(id) &&
        (['mic','system','import'].includes(source) && /^\d+-\d+\.wav$/.test(file) ||
          source==='originals' && file!=='.' && file!=='..' && file.length<=240 && !/[\u0000-\u001f\\]/.test(file))
      if(!dataFile&&!audioFile)throw Error('备份内含不支持的文件。')
      return join(item.directory,...parts)
    },
    takeDownload(ticket:string){
      const item=downloads.get(ticket)
      if(!item||item.expires<Date.now())return undefined
      downloads.delete(ticket)
      return {...item,stream:createReadStream(item.path),cleanup:()=>remove(item.directory)}
    },
    async close() {
      ranks.close()
      clearInterval(expiry)
      clearTimeout(lease)
      if(recording.active)await recording.stop(recording.active.meetingId,'本机网页服务已结束。').catch(()=>{})
      insights.disableAll()
      translations.disableAll()
      for(const controller of aiTasks.values())controller.abort()
      await Promise.all([...downloads.values(),...restores.values()].map(item=>remove(item.directory)))
    },
  }
}
