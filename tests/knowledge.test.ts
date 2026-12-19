import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, mkdir, rm, symlink, writeFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { strToU8, zipSync } from 'fflate'
import { Knowledge } from '../src/main/knowledge.ts'
import { parseDocument } from '../src/main/document-parser.ts'
import { Store } from '../src/main/database.ts'
import { clearImportedFolderAccess } from '../src/main/files.ts'
import type { MeetingFields } from '../src/shared/types.ts'

const fixture:MeetingFields={title:'Demo 尽调',company:'Demo',industry:'',location:'',type:'其他',startedAt:'',interviewee:'',
  participants:'',tags:'',background:'',project:'Demo',templateId:'pitch',privateMode:false}
const zip=(parts:Record<string,string>)=>zipSync(Object.fromEntries(Object.entries(parts).map(([name,text])=>[name,strToU8(text)])))

test('Word、Excel、PowerPoint、Markdown 可离线解析和定位',async()=>{
  const docx=zip({'word/document.xml':'<w:document xmlns:w="urn:test"><w:p><w:t>已签约 &amp; 上线</w:t></w:p></w:document>'})
  assert.match((await parseDocument('docx',docx))[0].text,/已签约 & 上线/)
  const xlsx=zip({'xl/sharedStrings.xml':'<sst><si><t>已验收</t></si></sst>',
    'xl/worksheets/sheet1.xml':'<worksheet><row><c t="s"><v>0</v></c><c><v>12</v></c></row></worksheet>'})
  assert.deepEqual(await parseDocument('xlsx',xlsx),[{location:'工作表 1',text:'已验收\t12'}])
  const pptx=zip({'ppt/slides/slide2.xml':'<p:sld xmlns:p="urn:test" xmlns:a="urn:test"><a:p><a:t>New market</a:t></a:p></p:sld>'})
  assert.deepEqual(await parseDocument('pptx',pptx),[{location:'幻灯片 2',text:'New market'}])
  assert.equal((await parseDocument('md',strToU8('# 毛利')))[0].text,'# 毛利')
  await assert.rejects(parseDocument('docx',zip({'word/document.xml':'<!DOCTYPE document SYSTEM "file:///tmp/private"><document/>'})),/XML/)
})

test('目录索引拒绝符号链接，支持排除、增量删除与撤销，备份不恢复授权',async t=>{
  const base=await mkdtemp(join(tmpdir(),'copilot-knowledge-'))
  const root=join(base,'authorized'), outside=join(base,'outside')
  await Promise.all([mkdir(root),mkdir(outside)])
  await Promise.all([writeFile(join(root,'demo.txt'),'Demo 公司本季度续费率 95%。'),writeFile(join(outside,'secret.txt'),'独立路径内容不可索引。')])
  await symlink(outside,join(root,'escape'))
  await symlink(join(outside,'secret.txt'),join(root,'secret.txt'))
  let busy=false
  const store=new Store(':memory:'), kb=new Knowledge(store,()=>busy,parseDocument)
  t.after(async()=>{kb.close();store.db.close();await rm(base,{recursive:true,force:true})})
  const meeting=store.create(fixture).meeting.id
  await kb.authorize(root)
  while(kb.status().scanning)await delay(8)
  const folder=kb.status().folders[0]
  assert.deepEqual(kb.list().map(item=>item.name),['demo.txt'])
  assert.equal(kb.list(undefined,'续费').length,1)
  assert.deepEqual(kb.search(meeting,'续费'),[])
  kb.scope(meeting,{mode:'mixed',folderIds:[folder.id],locked:true})
  const found=kb.search(meeting,'续费')
  assert.equal(found.length,1)
  assert.equal(kb.validateEvidence(meeting,found)[0].text,found[0].text)
  assert.throws(()=>kb.validateEvidence(meeting,[{...found[0],text:'未经审阅内容'}]),/资料或范围/)
  assert.throws(()=>kb.scope(meeting,{mode:'meeting',folderIds:[],locked:false}),/解锁/)
  busy=true
  await rename(join(root,'demo.txt'),join(root,'renamed.txt'))
  await kb.scan()
  assert.equal(kb.list()[0].name,'demo.txt')
  busy=false
  await kb.scan()
  assert.equal(kb.list()[0].name,'renamed.txt')
  kb.exclude(folder.id,['.txt'])
  while(kb.status().scanning)await delay(8)
  assert.deepEqual(kb.list(),[])
  assert.throws(()=>kb.validateEvidence(meeting,found),/资料或范围/)
  kb.remove(folder.id)
  assert.equal(kb.scope(meeting,{mode:'mixed',folderIds:[],locked:false}).locked,false)
  await kb.authorize(root)
  while(kb.status().scanning)await delay(8)
  clearImportedFolderAccess(store.db)
  assert.deepEqual(kb.status().folders,[])
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM material_fts').get()?.n,0)
})

test('会议材料版本、原文查看、范围和删除保留正确状态',async t=>{
  const store=new Store(':memory:'), kb=new Knowledge(store,()=>false,parseDocument)
  t.after(()=>{kb.close();store.db.close()})
  const first=store.create(fixture).meeting.id, second=store.create({...fixture,title:'另一场会议'}).meeting.id
  const a=await kb.import(first,'sales.txt',Buffer.from('今年签约 1200 万元'))
  assert.equal((await kb.import(first,'sales.txt',Buffer.from('今年签约 1200 万元'))).id,a.id)
  const b=await kb.import(first,'sales.txt',Buffer.from('今年签约 1500 万元'))
  assert.equal(b.version,2)
  assert.equal(kb.list(first).length,2)
  assert.deepEqual(kb.search(second,'签约'),[])
  await kb.reuse(second,a.id)
  assert.equal(kb.search(second,'签约')[0].text,'今年签约 1200 万元')
  const hit=kb.search(first,'1500')[0]
  kb.update(first,b.id,'尚待确认',false)
  assert.throws(()=>kb.validateEvidence(first,[hit]),/资料或范围/)
  assert.equal(kb.open(b.id,first).parts[0].text,hit.text)
  kb.delete(first,b.id)
  assert.throws(()=>kb.open(b.id,first),/范围/)
  store.delete(first)
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM material_fts').get()?.n,1)
})
