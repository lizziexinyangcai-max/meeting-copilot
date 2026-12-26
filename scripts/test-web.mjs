import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { Store } from '../src/main/database.ts'

const directory=await mkdtemp(join(tmpdir(),'meeting-copilot-web-tests-'))
const data=join(directory,'web')
const desktop=join(directory,'desktop')
await mkdir(join(desktop,'audio'),{recursive:true})
const legacy=new Store(join(desktop,'meetings.sqlite'))
const old=legacy.create({title:'桌面历史会议'}).meeting
legacy.note(old.id,'迁移前的桌面笔记')
legacy.db.close()
const available=createServer()
available.listen(0,'127.0.0.1')
await once(available,'listening')
const port=available.address().port
await new Promise(resolve=>available.close(resolve))
const origin='http://127.0.0.1:'+port
const server=spawn(process.execPath,[resolve('dist-web/server.cjs'),'--port='+port,'--data-dir='+data,'--desktop-dir='+desktop])
let output='', problems=''
server.stdout.on('data',data=>{output+=data})
server.stderr.on('data',data=>{problems+=data})
try{
  for(let i=0;i<100&&!output.includes('#access=');i++){
    if(server.exitCode!==null)throw Error(problems||'网页服务未启动。')
    await delay(35)
  }
  const token=output.match(/#access=([a-f0-9]{64})/)?.[1]
  assert(token,'本机访问凭据未生成。')
  const client=randomUUID()
  const headers={'Content-Type':'application/json','Origin':origin,'X-MC-Access':token,'X-MC-Client':client}
  const send=(command,args=[],override={})=>fetch(origin+'/api/rpc',{method:'POST',headers:{...headers,...override},body:JSON.stringify({command,args})})
  const call=async(command,...args)=>{
    const result=await send(command,args)
    const payload=await result.json()
    if(!result.ok)throw Error(payload.error)
    return payload.value
  }

  const html=await fetch(origin)
  assert.equal(html.status,200)
  assert.match(await html.text(),/Meeting Copilot/)
  assert.equal((await fetch(origin+'/recorder.js')).status,200)
  assert.equal((await send('meeting:list',[],{'X-MC-Access':'unknown'})).status,403)
  assert.equal((await send('meeting:list',[],{Origin:'http://other.example'})).status,403)
  assert.equal((await fetch(origin+'/access/'+'0'.repeat(64)+'/events')).status,403)
  assert.equal((await fetch(origin+'/provider-keys.json')).status,404)

  await call('web:import-desktop')
  assert.equal((await call('meeting:open',old.id)).notes,'迁移前的桌面笔记')
  const {meeting}=await call('meeting:create',{title:'浏览器录音 测试',notes:''})
  assert.equal((await call('meeting:search','录音 测试'))[0].id,meeting.id)
  await call('note:save',meeting.id,'本机网页笔记')
  assert.equal((await call('meeting:open',meeting.id)).notes,'本机网页笔记')
  assert.deepEqual((await call('insights:status',meeting.id)),{enabled:false,phase:'waiting'})

  const ready=await call('capture:prepare',meeting.id,'both',false,'')
  assert.equal(ready.mode,'both')
  await call('capture:ready',meeting.id)
  assert.equal((await send('capture:stop',[meeting.id],{'X-MC-Client':randomUUID()})).status,400)
  const mono=Buffer.alloc(64000,1).toString('base64')
  const remote=Buffer.alloc(64000,2).toString('base64')
  await call('capture:write',meeting.id,{startFrame:0,tracks:{mic:mono,system:remote}})
  await call('capture:phase',meeting.id,'paused')
  assert.equal((await call('meeting:open',meeting.id)).meeting.status,'paused')
  await call('capture:phase',meeting.id,'recording')
  await call('capture:write',meeting.id,{startFrame:32000,tracks:{mic:mono,system:remote}})
  await call('capture:stop',meeting.id)
  const detail=await call('meeting:open',meeting.id)
  assert.deepEqual([...detail.sources].sort(),['mic','system'])
  assert.equal(detail.meeting.durationMs,4000)
  const playback=await fetch(origin+'/access/'+token+'/audio/'+meeting.id+'/system',{headers:{range:'bytes=44-71'}})
  assert.equal(playback.status,206)
  assert.deepEqual(Buffer.from(await playback.arrayBuffer()),Buffer.alloc(28,2))
  const text=await call('export:meeting',meeting.id,'md')
  assert.match(await (await fetch(origin+'/access/'+token+'/download/'+text)).text(),/本机网页笔记/)
  const audio=await call('export:meeting',meeting.id,'wav')
  assert.equal(Buffer.from(await (await fetch(origin+'/access/'+token+'/download/'+audio)).arrayBuffer()).subarray(0,2).toString(),'PK')
  const layout=JSON.stringify({type:'doc',content:[{type:'paragraph',attrs:{audioMs:1200},content:[{type:'text',text:'本机网页笔记'}]}]})
  await call('note:save',meeting.id,'本机网页笔记',layout)
  assert.equal((await call('meeting:open',meeting.id)).noteLayout,layout)
  const backup=await call('backup:create')
  const backupDownload=await fetch(origin+'/access/'+token+'/download/'+backup)
  assert.equal(backupDownload.status,200)
  const archive=join(directory,'backup.zip')
  const extracted=join(directory,'backup')
  await writeFile(archive,Buffer.from(await backupDownload.arrayBuffer()))
  execFileSync('/usr/bin/ditto',['-x','-k',archive,extracted])
  const [backupFolder]=await readdir(extracted)
  const restore=await call('web:restore-begin')
  for(const file of ['meeting-copilot-backup.json','meetings.sqlite',
    'audio/'+meeting.id+'/mic/0-32000.wav','audio/'+meeting.id+'/mic/32000-32000.wav',
    'audio/'+meeting.id+'/system/0-32000.wav','audio/'+meeting.id+'/system/32000-32000.wav']){
    const result=await fetch(origin+'/api/restore/'+restore,{method:'POST',headers:{...headers,'X-MC-File':encodeURIComponent(file)},
      body:await readFile(join(extracted,backupFolder,file))})
    assert.equal(result.status,200)
  }
  assert.equal(await call('web:restore-finish',restore),true)
  assert.equal((await call('meeting:open',meeting.id)).notes,'本机网页笔记')
  assert.equal((await call('meeting:open',meeting.id)).noteLayout,layout)
  const note=await call('settings:board')
  assert(note===null||note.rows.length>=2)
  const board=await call('settings:public-board','cache')
  assert.equal(board.status,'bundled')
  assert(board.snapshot.models.length>=5&&!JSON.stringify(board).includes('"raw"'))
  await assert.rejects(call('settings:public-board','https://example.org'))
  await assert.rejects(call('app:aa-view',true))
  const settings=await call('settings:get')
  const fixtureKey='test-fixture-do-not-use'
  const saved=await call('settings:save',{...settings,asrKey:fixtureKey})
  assert.equal(saved.asr.hasKey,true)
  assert(!JSON.stringify(saved).includes(fixtureKey))
  const fileFixture=randomUUID()
  const fileOnly=await call('settings:save',{...saved,asrKey:'',asrFileKey:fileFixture})
  assert.equal(fileOnly.hasAsrFileKey,true)
  assert.equal(fileOnly.asr.hasKey,false)
  assert(!JSON.stringify(fileOnly).includes(fileFixture))
  const both=await call('settings:save',{...fileOnly,asrKey:fixtureKey})
  assert(both.hasAsrFileKey&&both.asr.hasKey)
  const loaded=await call('settings:get')
  assert(loaded.hasAsrFileKey&&!JSON.stringify(loaded).includes(fileFixture))
  assert(!(await readFile(join(data,'library','meetings.sqlite'))).includes(fileFixture))
  const cleared=await call('settings:save',{...both,asrFileKey:''})
  assert(cleared.asr.hasKey&&!cleared.hasAsrFileKey)
  const secretA=randomUUID(),secretB=randomUUID()
  const firstModel=await call('settings:save',{...cleared,llmKey:secretA})
  const changedModel=await call('settings:save',{...firstModel,llm:{baseUrl:'https://api.moonshot.cn/v1',model:'kimi-k3.1-pro'},chatModel:'',llmKey:secretB})
  assert(changedModel.savedProviders.includes('deepseek')&&changedModel.savedProviders.includes('kimi'))
  const restoredModel=await call('settings:save',{...firstModel})
  assert(restoredModel.llm.hasKey&&restoredModel.asr.hasKey)
  const vault=JSON.parse(await readFile(join(data,'provider-keys.json'),'utf8'))
  assert.equal(vault.llm.key,secretA)
  assert.equal(vault.otherProviders.llm[0].key,secretB)
  for(const secret of [secretA,secretB]){
    assert(!JSON.stringify(await call('settings:get')).includes(secret))
    assert(!(await readFile(join(data,'library','meetings.sqlite'))).includes(secret))
  }
  assert.equal((await stat(join(data,'provider-keys.json'))).mode&0o777,0o600)
  assert((await readdir(join(data,'library','audio',meeting.id))).includes('system'))
  console.log('网页端 HTTP 验证通过。覆盖了权限隔离、桌面迁移、双轨 PCM、录音续写、回听范围、导出、备份和本机 Key 权限。')
}finally{
  const exited=once(server,'exit')
  if(server.exitCode===null){server.kill('SIGTERM');await exited}
  await rm(directory,{force:true,recursive:true})
}
