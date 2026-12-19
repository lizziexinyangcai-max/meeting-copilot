import assert from 'node:assert/strict'
import test from 'node:test'
import { Store } from '../src/main/database.ts'
import { FeishuConnector } from '../src/main/feishu.ts'
import type { MeetingFields } from '../src/shared/types.ts'

const config={appId:'cli_test_app',folder:'acceptance_folder',enabled:true}
const fields:MeetingFields={title:'合成纪要',company:'',industry:'',type:'其他',startedAt:'',location:'',interviewee:'',
  participants:'',tags:'',background:'',project:'',templateId:'pitch',privateMode:false}
const documentId='test_feishu_document'
const documents='/open-apis/docx/v1/documents'
const children=documents+'/'+documentId+'/blocks/'+documentId+'/children'
const ok=(data:unknown)=>Response.json({code:0,data})

function setup(transport:typeof fetch){
  const store=new Store(':memory:')
  const connector=new FeishuConnector(store,{
    read:async()=>({feishu:{url:config.appId,key:'test_only'}}),
    save:async()=>{},
  },async(input,init)=>{
    const url=new URL(String(input))
    assert.equal(url.origin,'https://open.feishu.cn')
    if(url.pathname==='/open-apis/auth/v3/tenant_access_token/internal'){
      assert.deepEqual(JSON.parse(String(init?.body)),{app_id:config.appId,app_secret:'test_only'})
      return Response.json({code:0,tenant_access_token:'fixture_token'})
    }
    assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer fixture_token')
    return transport(input,init)
  })
  const meeting=store.create(fields).meeting
  return {store,connector,meeting,document:(content:string)=>store.addDocument(meeting.id,{
    templateId:'pitch',mode:'detailed',model:'fixture',content,citations:[],evidence:{},
  })}
}

test('飞书大篇幅正文分批写入和分批回读，一份本地版本只新建一次',async t=>{
  const blocks:unknown[]=[]
  const writes:{offset:number;token:string|null}[]=[]
  let creations=0
  const {store,connector,meeting,document}=setup(async(input,init)=>{
    const url=new URL(String(input))
    if(url.pathname==='/open-apis/drive/v1/files'){
      assert.equal(url.searchParams.get('folder_token'),config.folder)
      assert.equal(init?.method,'GET')
      return ok({files:[]})
    }
    if(url.pathname===documents){
      creations++
      assert.deepEqual(JSON.parse(String(init?.body)),{folder_token:config.folder,title:'合成纪要 · 纪要 v1'})
      return ok({document:{document_id:documentId}})
    }
    assert.equal(url.pathname,children)
    if(init?.method==='POST'){
      const body=JSON.parse(String(init.body))
      assert.ok(body.children.length<=50)
      assert.equal(body.index,blocks.length)
      writes.push({offset:body.index,token:url.searchParams.get('client_token')})
      blocks.push(...body.children)
      return ok({})
    }
    const second=url.searchParams.get('page_token')==='page_two'
    return ok({items:second?blocks.slice(50):blocks.slice(0,50),has_more:!second,page_token:'page_two'})
  })
  t.after(()=>store.db.close())
  await connector.save(config)
  await connector.test()
  const note=document('虚构会议\r\n\r\n'+'数字 17，毛利率 41.7% 🧪\n'.repeat(1800))
  const publish=()=>connector.publish(meeting.id,note.id,config.folder,note.content,true)
  const receipt={documentId,status:'complete'}
  assert.deepEqual(await publish(),receipt)
  assert.deepEqual(await connector.verify(meeting.id,note.id),receipt)
  assert.deepEqual(await publish(),receipt)
  assert.deepEqual(connector.status(meeting.id,note.id),receipt)
  assert.equal(creations,1)
  assert.deepEqual(writes.map(write=>write.offset),[0,50])
  assert.equal(writes[0].token,note.id)
  assert.notEqual(writes[1].token,writes[0].token)
})

test('飞书正文回读失败保留远端 ID，恢复核验只读取已有文档',async t=>{
  let text=''
  let readable=false
  let writes=0
  const {store,connector,meeting,document}=setup(async(input,init)=>{
    const path=new URL(String(input)).pathname
    if(init?.method==='POST')writes++
    if(path===documents)return ok({document:{document_id:documentId}})
    assert.equal(path,children)
    if(init?.method==='POST'){
      text=JSON.parse(String(init.body)).children[0].text.elements[0].text_run.content
      return ok({})
    }
    return readable?ok({items:[{block_type:2,text:{elements:[{text_run:{content:text}}]}}]}):
      Response.json({code:1770002},{status:404})
  })
  t.after(()=>store.db.close())
  await connector.save(config)
  const note=document('合成测试\n两行正文')
  const publish=()=>connector.publish(meeting.id,note.id,config.folder,note.content,true)
  await assert.rejects(publish(),/1770002/)
  assert.deepEqual(connector.status(meeting.id,note.id),{documentId,status:'partial'})
  await assert.rejects(publish(),/未确认/)
  readable=true
  assert.deepEqual(await connector.verify(meeting.id,note.id),{documentId,status:'complete'})
  assert.equal(writes,2)
})

test('飞书同步在目标或审阅内容变更时停止，未知的创建结果不可重试',async t=>{
  let attempts=0
  const {store,connector,meeting,document}=setup(async()=>{
    attempts++
    if(attempts===1)return Response.json({code:1770039},{status:403})
    throw new TypeError('网络中断')
  })
  t.after(()=>store.db.close())
  await connector.save(config)
  const note=document('合成测试')
  const publish=(folder=config.folder,reviewed=note.content)=>connector.publish(meeting.id,note.id,folder,reviewed,true)
  await assert.rejects(publish('different_folder'),/目标目录/)
  await assert.rejects(publish(config.folder,'其他内容'),/重新审阅/)
  store.update(meeting.id,{privateMode:true})
  await assert.rejects(publish(),/未授权/)
  store.update(meeting.id,{privateMode:false})
  assert.equal(attempts,0)
  await assert.rejects(publish(),/1770039/)
  assert.equal(connector.status(meeting.id,note.id),null)
  await assert.rejects(publish(),/网络中断/)
  assert.deepEqual(connector.status(meeting.id,note.id),{documentId:'',status:'creating'})
  await assert.rejects(publish(),/未确认/)
  assert.equal(attempts,2)
})
