import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createServer} from 'node:http'
import {Store} from '../src/main/database.ts'
import {AsrJobs} from '../src/main/asr.ts'
import {webService} from '../src/web/service.ts'
import {agendaLines,expansionSuggestions,visibleQuestions} from '../src/shared/diligence.ts'
import {entriesFor,packs,matchingPacks,candidates} from '../src/shared/hotwords.ts'
import {checkUpdate,installer,newer,updateURL} from '../src/main/updates.ts'
const fields={title:'仅限测试的标题',company:'',industry:'',type:'访谈',startedAt:'',location:'',interviewee:'',participants:'',
  tags:'',background:'',project:'测试项目',templateId:'pitch',privateMode:false}

test('问题清单保留勾选状态、去重、过滤已经准备的问题',()=>{
  const items=agendaLines('1. 谁付费？\n- 谁付费?\n2、合同期多长？')
  assert.equal(items.length,2)
  items[0].done=true
  assert.equal(agendaLines('谁付费?',items)[0].done,true)
  assert.deepEqual(expansionSuggestions('谁付费？','1. 谁付费？\n2. 如何定价？\n如何定价?\n说明'),['如何定价？'])
  assert.throws(()=>agendaLines('x'.repeat(401)))
  assert.deepEqual(visibleQuestions({updatedAt:null,topics:[],questions:[{id:'1',question:'谁付费？',reason:'',status:'open',evidence:[]}]},[],items),[])
})

test('转写结束仅在已开启项目内学习，手工词优先，删除后不再学习，重启仍生效',async t=>{
  const root=await mkdtemp(join(tmpdir(),'mc-terms-'))
  const path=join(root,'db.sqlite')
  let store=new Store(path)
  t.after(async()=>{store.db.close();await rm(root,{recursive:true,force:true})})
  const {meeting:{id}}=store.create({...fields,agenda:agendaLines('谁付费？')})
  const add=(n:number,startMs:number,raw:string,confidence=1,corrected:string|null=null)=>store.appendLiveSegment(id,'test',
    {id:'s'+n,source:'system',startMs,endMs:startMs+100,raw,confidence,corrected,starred:false})
  add(1,0,'先进封装 FPGA ARR QXYZ')
  add(2,500,'先进封装 FPGA ARR QXYZ')
  add(3,5000,'先进封装 FPGA ARR QXYZ 量化精度')
  add(4,10000,'先进封装 FPGA ARR QXYZ 量化精度',0.2)
  assert.equal(store.learnTerms(id),0)
  store.setLearning(id,fields.project,true)
  assert.equal(store.learnTerms(id),0)
  add(5,15000,'错误',0.2,'先进封装 FPGA ARR QXYZ')
  store.saveDictionary(entriesFor(['ARR','arr'],[],'','人工'))
  const jobs=new AsrJobs(store,root,async()=>({transcribeFile:async()=>{throw Error('没有音频不应调用')}}),()=>{})
  await jobs.start(id,false)
  assert.deepEqual(new Set(store.terms(fields.project)),new Set(['先进封装','FPGA','ARR']))
  assert.deepEqual(store.terms('其他项目'),['ARR'])
  assert.deepEqual(store.termSuggestions(id).items.map(x=>x.term),['QXYZ'])
  assert(!entriesFor(packs['半导体'],store.dictionary(),fields.project,'芯片').some(x=>x.term==='FPGA'))
  store.deleteTerm(store.dictionary().find(x=>x.term==='FPGA')!.id)
  store.db.close()
  store=new Store(path)
  assert.equal(store.learnTerms(id),0)
  assert.equal(store.termSuggestions(id).auto,true)
  assert.equal(store.get(id).agenda?.[0].text,'谁付费？')
  store.update(id,{privateMode:true})
  assert.deepEqual(store.termSuggestions(id).items,[])
  assert.equal(store.learnTerms(id),0)
  assert.throws(()=>store.setLearning(id,fields.project,true))
})

test('通用知识和扩展问题通过兼容接口发送，隔离会议上下文并校验授权、模型与敏感模式',async t=>{
  const calls:string[]=[]
  const server=createServer(async(req,res)=>{
    let body=''
    for await(const chunk of req)body+=chunk
    calls.push(body)
    res.writeHead(200,{'Content-Type':'application/json'})
    res.end(JSON.stringify({choices:[{message:{content:'合同期限有多长？'}}]}))
  })
  await new Promise<void>((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok))
  t.after(()=>{server.close()})
  const addr=server.address()
  if(!addr||typeof addr==='string')throw Error('missing port')
  const root=await mkdtemp(join(tmpdir(),'mc-questions-'))
  const store=new Store(':memory:')
  const service=await webService(root,store,root,()=>{})
  t.after(async()=>{await service.close();store.db.close();await rm(root,{recursive:true,force:true})})
  const target={baseUrl:'http://127.0.0.1:'+addr.port+'/v1',model:'local-test'}
  store.saveSettings({...store.getSettings(),chatModel:'',llm:{...target,hasKey:false}})
  const id=store.create(fields).meeting.id
  const invoke=(key:string,text:string,yes=true,model=target)=>service.invoke(key,[id,text,yes,model],'local')
  await assert.rejects(invoke('ai:general','no',false))
  await assert.rejects(invoke('ai:expand','no',true,{...target,model:'stale'}))
  await invoke('ai:general','非会议问题')
  store.note(id,'唯一的会议原文')
  assert.deepEqual(await invoke('ai:expand','谁付款？'),['合同期限有多长？'])
  await invoke('ai:ask','会议问题')
  assert.equal(calls.length,3)
  assert.doesNotMatch(calls[0]+calls[1],/唯一的会议原文|仅限测试的标题/)
  assert.doesNotMatch(calls[1]+calls[2],/非会议问题/)
  assert.match(calls[2],/唯一的会议原文/)
  assert.deepEqual(store.detail(id).chats.map(x=>!!x.general),[true,true,false,false])
  const note=(yes=true,destination=target,action='polish')=>service.invoke('ai:note',[id,'仅选中的数据 12%',yes,destination,action],'local')
  await assert.rejects(note(false))
  await assert.rejects(note(true,{...target,model:'stale'}))
  await assert.rejects(note(true,target,'other'))
  for(const action of ['polish','outline','explain'])assert.equal(await note(true,target,action),'合同期限有多长？')
  for(const call of calls.slice(3)){
    assert.equal(JSON.parse(call).messages.at(-1).content,'仅选中的数据 12%')
    assert.doesNotMatch(call,/唯一的会议原文|仅限测试的标题|非会议问题/)
  }
  assert.equal(store.detail(id).chats.length,4)
  store.update(id,{privateMode:true})
  await assert.rejects(note())
  await assert.rejects(invoke('ai:general','no'))
  await assert.rejects(invoke('ai:expand','no'))
  assert.equal(calls.length,6)
})

test('更新检查只认正式版本，按系统选择官方文件，不采用外部下载地址',async()=>{
  assert(newer('1.10.0','1.9.0'))
  assert(!newer('1.3.1','1.4.0'))
  assert.throws(()=>updateURL('1.4.1/../../bad'))
  assert.equal(installer('1.4.1','win32','x64'),'Meeting-Copilot-1.4.1-Windows-x64-Setup.exe')
  assert.equal(installer('1.4.1','darwin','arm64'),'Meeting-Copilot-1.4.1-macOS-arm64.dmg')
  const data={tag_name:'v1.4.1',draft:false,prerelease:false,assets:[{name:installer('1.4.1'),state:'uploaded',browser_download_url:'https://invalid.test'}]}
  const result=await checkUpdate('1.4.0',async()=>Response.json(data))
  assert(result.available)
  assert.match(updateURL(result.latest),/^https:\/\/github.com\/lizziexinyangcai-max\/meeting-copilot\/releases\/download\//)
  await assert.rejects(checkUpdate('1.4.0',async()=>Response.json({...data,prerelease:true})))
})

test('行业词包支持跨领域检索、完整型号匹配和项目去重',()=>{
  assert(matchingPacks(' ｎｒｅ ').includes('芯片设计与定制'))
  assert(matchingPacks('短剧').includes('短剧与视频制作'))
  for(const [name,words] of Object.entries(packs)){
    assert.equal(entriesFor(words,[],'',name).length,words.length)
    assert(words.length<=200)
  }
  const detect=(raw:string)=>candidates([0,4000].map(startMs=>({startMs,raw,corrected:null,confidence:1})) as Parameters<typeof candidates>[0],[])
  assert.deepEqual(detect('1x6T 11.6T 1.6Tb'),[])
  const terms=detect('NRE和1.6T，还有HBM3E和灵巧手')
  for(const term of ['NRE','1.6T','HBM3E','灵巧手'])assert(terms.some(t=>t.term===term&&t.builtin))
  const global=entriesFor(packs['半导体'],[],'','半导体')
  assert(!entriesFor(packs['芯片设计与定制'],global,'项目','定制').some(t=>t.term==='ASIC'))
})

test('更新只接受正式版固定路径和匹配的文件大小、SHA-256，拒绝降级与站外重定向',async t=>{
  const {downloadUpdate}=await import('../src/main/updates.ts')
  const {createHash}=await import('node:crypto')
  const {readFile}=await import('node:fs/promises')
  const root=await mkdtemp(join(tmpdir(),'mc-releases-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const body='release-test'
  const digest='sha256:'+createHash('sha256').update(body).digest('hex')
  const name='Meeting-Copilot-1.5.1-Windows-x64.zip'
  const release=await checkUpdate('1.5.0',async()=>Response.json({tag_name:'v1.5.1',draft:false,prerelease:false,
    assets:[{name,state:'uploaded',digest,size:body.length,browser_download_url:'https://invalid.test'}]}),true)
  const progress:number[]=[]
  const file=await downloadUpdate(release,root,n=>progress.push(n),async url=>{
    assert.equal(String(url),'https://github.com/lizziexinyangcai-max/meeting-copilot/releases/download/v1.5.1/'+name)
    return new Response(body)
  })
  assert.equal(await readFile(file,'utf8'),body)
  assert.equal(progress.at(-1),100)
  for(const change of [{current:'1.5.2'},{asset:'../unsafe.exe'},{digest:''},{size:0}]){
    let contacted=false
    await assert.rejects(downloadUpdate({...release,...change},root,()=>{},async()=>{contacted=true;return new Response(body)}))
    assert(!contacted)
  }
  for(const invalid of ['bad',body+'!',body.toUpperCase()]){
    await assert.rejects(downloadUpdate(release,root,()=>{},async()=>new Response(invalid),{retryMs:1}),/校验|大小/)
  }
  await assert.rejects(downloadUpdate(release,root,()=>{},async()=>Response.redirect('https://invalid.test')),/地址异常/)
})

test('下载按字节续传，支持跨次重试、并行组装、超时恢复、暂停与安全回退',async t=>{
  const {downloadUpdate}=await import('../src/main/updates.ts')
  const {createHash}=await import('node:crypto')
  const {readFile}=await import('node:fs/promises')
  const root=await mkdtemp(join(tmpdir(),'mc-resume-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const body='0123456789abc'
  const release={asset:'Meeting-Copilot-1.5.1-Windows-x64.zip',portable:true,current:'1.5.0',latest:'1.5.1',
    size:body.length,available:true,digest:'sha256:'+createHash('sha256').update(body).digest('hex')}
  const requests:string[]=[]
  const range=(opts?:RequestInit)=>new Headers(opts?.headers).get('range')??''
  const partial=(header:string)=>{
    const [,lo,hi]=/^bytes=(\d+)-(\d+)$/.exec(header)!
    return new Response(body.slice(+lo,+hi+1),{status:206,headers:{'Content-Range':'bytes '+lo+'-'+hi+'/'+body.length}})
  }
  const get=async(request:typeof fetch,parallel=false,signal?:AbortSignal)=>{
    const file=await downloadUpdate(release,root,()=>{},request,{retryMs:1,parallelThreshold:parallel?3:100,idleMs:200,signal})
    assert.equal(await readFile(file,'utf8'),body)
  }
  await get(async(_,opts)=>{
    const header=range(opts)
    requests.push(header)
    return partial(header)
  },true)
  assert.deepEqual(requests.sort(),['bytes=0-3','bytes=4-7','bytes=8-12'])
  await assert.rejects(get(async(_,opts)=>range(opts)?new Response(null,{status:503}):new Response(body.slice(0,5))),/进度已保留/)
  await assert.rejects(get(async()=>new Response(body.slice(5),{status:206,headers:{'Content-Range':'bytes 0-7/13'}})),/范围异常/)
  let resumed=''
  await get(async(_,opts)=>{resumed=range(opts);return partial(resumed)})
  assert.equal(resumed,'bytes=5-12')
  let retries=0
  await get(async(_,opts)=>{
    if(!retries++)return new Promise<Response>((_,reject)=>opts?.signal?.addEventListener('abort',()=>reject(Error('idle'))))
    return new Response(body)
  })
  assert.equal(retries,2)
  let ignored=false
  await get(async(_,opts)=>{if(range(opts))ignored=true;return new Response(body)},true)
  assert(ignored)
  const controller=new AbortController()
  await assert.rejects(get(async(_,opts)=>{
    if(!range(opts))return new Response(body.slice(0,3))
    controller.abort()
    return new Response(null,{status:503})
  },false,controller.signal),{name:'AbortError'})
  let restarted=''
  await get(async(_,opts)=>{restarted=range(opts);return new Response(body)})
  assert.equal(restarted,'bytes=3-12')
})

test('图片笔记按光标顺序还原，传给模型的笔记文本不含本地图片引用',async()=>{
  const {noteImage,noteSections,plainNotes}=await import('../src/shared/transcript.ts')
  const a='840ad147-b9b0-4fe0-bf80-d7807f6d928e',b='2e47ee76-668e-43d0-94b9-1b17ce7a7e26'
  const text='标题'+noteImage(a)+noteImage(b)+'\n结论'
  const parts=noteSections(text)
  assert.deepEqual(parts.map(p=>[p.text,p.image]),[['标题',a],['',b],['\n结论',undefined]])
  for(const part of parts)assert.equal(text.slice(part.start,part.start+part.text.length),part.text)
  assert.doesNotMatch(plainNotes(text),/mc-note|840ad147|2e47ee76/)
  assert.equal(noteSections('![笔记图片](mc-note:../secret)').length,1)
})

import {editNoteLines,inlineNote,type LineAction} from '../src/shared/note-edit.ts'
function noteAction(text:string,action:LineAction,start=text.length,end=start){
  const edit=editNoteLines(text,start,end,action)
  return edit?{text:text.slice(0,edit.from)+edit.insert+text.slice(edit.to),start:edit.start,end:edit.end}:undefined
}
test('笔记不填示例文字，当前行切换格式，多行选区不改变下一行',()=>{
  assert.deepEqual(noteAction('','bullet'),{text:'- ',start:2,end:2})
  assert.equal(noteAction('','todo')?.text,'- [ ] ')
  assert.equal(noteAction('回款','bullet',1)?.text,'- 回款')
  assert.equal(noteAction('- 回款','bullet')?.text,'回款')
  assert.equal(noteAction('- 回款','todo')?.text,'- [ ] 回款')
  assert.deepEqual(noteAction('甲\n乙\n丙','ordered',0,4),{text:'1. 甲\n2. 乙\n丙',start:0,end:9})
  assert.equal(noteAction('甲\n乙','heading',0,3)?.text,'## 甲\n## 乙')
  assert.deepEqual(inlineNote('',0,0,'**'),{from:0,to:0,insert:'****',start:2,end:2})
  assert.equal(inlineNote('**甲**',2,3,'**').insert,'甲')
})
test('列表支持多行分层、自动续写、空项退级和中文行中拆分',()=>{
  assert.deepEqual(noteAction('- 甲','indent'),{text:'  - 甲',start:5,end:5})
  assert.equal(noteAction('- 甲\n- 乙','indent',0,7)?.text,'  - 甲\n  - 乙')
  assert.equal(noteAction('  - 甲\n  - 乙','outdent',0,11)?.text,'- 甲\n- 乙')
  assert.equal(noteAction('  - 甲乙','enter',5)?.text,'  - 甲\n  - 乙')
  assert.equal(noteAction('  - ','enter')?.text,'- ')
  assert.equal(noteAction('- ','enter')?.text,'')
  assert.equal(noteAction('- 甲','backspace',2)?.text,'甲')
  assert.equal(noteAction('1. 甲\n2. 乙','indent')?.text,'1. 甲\n   1. 乙')
  assert.equal(noteAction('3. 甲\n   1. 乙\n   2. ','enter')?.text,'3. 甲\n   1. 乙\n4. ')
  assert.equal(noteAction('9. 甲','enter')?.text,'9. 甲\n10. ')
  assert.equal(noteAction('  - [x] 甲','enter')?.text,'  - [x] 甲\n  - [ ] ')
  assert.equal(noteAction('  - [ ] 甲','check')?.text,'  - [x] 甲')
  assert.equal(noteAction('正文','indent'),undefined)
  assert.equal(noteAction('~~~\n- 甲','enter'),undefined)
})
test('同图多次插入可保存独立尺寸，既有图片兼容，纯文字不含尺寸与引用',async()=>{
  const {noteImage,noteSections,plainNotes}=await import('../src/shared/transcript.ts')
  const id='840ad147-b9b0-4fe0-bf80-d7807f6d928e'
  const value='甲'+noteImage(id,50)+'乙'+noteImage(id)+'丙'+noteImage(id,300)
  assert.deepEqual(noteSections(value).map(p=>[p.text,p.width]),[['甲',50],['乙',undefined],['丙',100],['',undefined]])
  assert.equal(plainNotes(value),'甲\n[本地图片]\n乙\n[本地图片]\n丙\n[本地图片]\n')
})

test('笔记排版与正文一起保存，旧客户端改写时清理排版，移除会议后不留副本',()=>{
  const store=new Store(':memory:')
  try{
    const id=store.create(fields).meeting.id
    const layout=JSON.stringify({type:'doc',content:[{type:'paragraph',attrs:{audioMs:5120}}]})
    store.note(id,'旧笔记')
    assert.equal(store.detail(id).noteLayout,undefined)
    store.note(id,'新笔记',layout)
    assert.equal(store.detail(id).noteLayout,layout)
    assert.throws(()=>store.note(id,'损坏','{'))
    assert.equal(store.detail(id).notes,'新笔记')
    store.note(id,'纯文本')
    assert.equal(store.detail(id).noteLayout,undefined)
    store.note(id,'新笔记',layout)
    store.delete(id)
    assert.equal(store.db.prepare('SELECT * FROM note_layout').all().length,0)
  }finally{store.db.close()}
})

test('录音开始书写时打点，续写、停录、加载和撤销不覆盖时间',async()=>{
  const {Schema}=await import('@tiptap/pm/model')
  const {EditorState}=await import('@tiptap/pm/state')
  const {history,undo,redo}=await import('@tiptap/pm/history')
  const {noteTiming}=await import('../src/shared/note-timing.ts')
  const schema=new Schema({nodes:{doc:{content:'paragraph+'},paragraph:{content:'text*',attrs:{audioMs:{default:null}}},text:{}}})
  let ms:number|null=500
  let state=EditorState.create({schema,plugins:[noteTiming(()=>ms),history()]})
  state=state.apply(state.tr.insertText('旧笔记').setMeta('loadingNote',true).setMeta('addToHistory',false))
  assert.equal(state.doc.firstChild?.attrs.audioMs,null)
  state=state.apply(state.tr.split(4))
  ms=17890
  state=state.apply(state.tr.insertText('新内容'))
  assert.equal(state.doc.lastChild?.attrs.audioMs,17890)
  ms=20120
  state=state.apply(state.tr.insertText('，续写'))
  assert.equal(state.doc.lastChild?.attrs.audioMs,17890)
  undo(state,tr=>{state=state.apply(tr)})
  redo(state,tr=>{state=state.apply(tr)})
  assert.equal(state.doc.lastChild?.attrs.audioMs,17890)
  ms=null
  state=state.apply(state.tr.insert(state.doc.content.size,schema.node('paragraph',null,schema.text('暂停'))))
  assert.equal(state.doc.lastChild?.attrs.audioMs,null)
})
