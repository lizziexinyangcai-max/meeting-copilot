import { randomUUID } from 'node:crypto'
import type { FeishuReceipt, FeishuSettings } from '../shared/types.ts'
import type { Store } from './database.ts'
import type { Secrets } from './secrets.ts'
import { setTimeout as pause } from 'node:timers/promises'

const origin='https://open.feishu.cn/open-apis'
const identifier=/^[A-Za-z0-9_-]{6,120}$/
class FeishuApiError extends Error {
  constructor(readonly status:number,readonly code:number|undefined){
    super('飞书请求失败（'+String(code??status)+'）。请核对应用权限、目录与凭据。')
  }
}

function documentChunks(content:string){
  const characters=Array.from(content.replace(/\r\n?/g,'\n').trim())
  if(characters.length>50000)throw Error('此版本超出单次同步限制，请缩短后保存一个新版本。')
  const chunks:string[]=[]
  for(let offset=0;offset<characters.length;offset+=500)chunks.push(characters.slice(offset,offset+500).join(''))
  return chunks
}

export class FeishuConnector {
  constructor(private store:Store,private secrets:Pick<Secrets,'read'|'save'>,private transport=fetch){}
  settings():FeishuSettings {
    const row=this.store.db.prepare('SELECT data FROM feishu_settings WHERE id=1').get()
    return row?JSON.parse(String(row.data)):{appId:'',folder:'',enabled:false}
  }
  async save(input:FeishuSettings,key?:string){
    if(typeof input?.enabled!=='boolean'||typeof input.appId!=='string'||typeof input.folder!=='string'||
      input.appId&&!identifier.test(input.appId)||input.folder&&!identifier.test(input.folder))throw Error('飞书 App ID 或目录 Token 无效。')
    if(input.enabled&&(!input.appId||!input.folder))throw Error('启用前请填写 App ID 与目录 Token。')
    if(key!==undefined||!input.enabled){
      if(key!==undefined&&(typeof key!=='string'||key.length>4000))throw Error('飞书 App Secret 无效。')
      const keys={...await this.secrets.read()}
      if(input.enabled&&key?.trim())keys.feishu={url:input.appId,key:key.trim()}
      else delete keys.feishu
      await this.secrets.save(keys)
    }
    this.store.db.prepare('INSERT OR REPLACE INTO feishu_settings VALUES(1,?)').run(JSON.stringify(input))
  }
  private async call(path:string,body?:object,token?:string){
    const response=await this.transport(origin+path,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(20000),
      headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json; charset=utf-8'}:{})},
      ...(body?{body:JSON.stringify(body)}:{})})
    const data=await response.json().catch(()=>null)
    if(!response.ok||data?.code!==0)throw new FeishuApiError(response.status,typeof data?.code==='number'?data.code:undefined)
    return data
  }
  private async token(config:FeishuSettings){
    if(!config.enabled)throw Error('请先在设置中启用飞书。')
    const credential=(await this.secrets.read()).feishu
    if(!credential||credential.url!==config.appId)throw Error('请填写当前自建应用的 App Secret。')
    const response=await this.call('/auth/v3/tenant_access_token/internal',{app_id:config.appId,app_secret:credential.key})
    if(typeof response.tenant_access_token!=='string')throw Error('飞书未返回有效授权。')
    return response.tenant_access_token as string
  }
  async test(){
    const config=this.settings(), token=await this.token(config)
    await this.call('/drive/v1/files?page_size=1&folder_token='+encodeURIComponent(config.folder),undefined,token)
  }
  status(id:string,version:string):FeishuReceipt|null{
    const row=this.store.db.prepare('SELECT document,status FROM feishu_sync WHERE meeting_id=? AND version_id=?').get(id,version)
    return row?{documentId:String(row.document),status:row.status as FeishuReceipt['status']}:null
  }
  private async remoteBody(document:string,token:string){
    const parts:string[]=[]
    const path='/docx/v1/documents/'+document+'/blocks/'+document+'/children?page_size=50'
    let page=''
    for(let i=0;i<5;i++){
      const result=(await this.call(path+(page?'&page_token='+encodeURIComponent(page):''),undefined,token)).data
      if(!Array.isArray(result?.items))throw Error('飞书未返回可验证的文档块。')
      for(const item of result.items){
        if(item?.block_type!==2||item.children?.length||!Array.isArray(item.text?.elements))throw Error('远端文档已修改，请在飞书检查内容。')
        for(const element of item.text.elements){
          if(typeof element?.text_run?.content!=='string')throw Error('远端文档含有其他内容，请在飞书检查。')
          parts.push(element.text_run.content)
        }
      }
      if(!result.has_more)return parts.join('')
      if(typeof result.page_token!=='string'||!result.page_token||page===result.page_token)throw Error('飞书文档分页未能完成。')
      page=result.page_token
    }
    throw Error('飞书文档块超出验收范围。')
  }
  private async confirmBody(id:string,version:string,document:string,expected:string,token:string){
    for(const wait of [0,350,900]){
      if(wait)await pause(wait)
      if(await this.remoteBody(document,token)===expected){
        this.store.db.prepare('UPDATE feishu_sync SET status=? WHERE meeting_id=? AND version_id=? AND document=?').run('complete',id,version,document)
        return {documentId:document,status:'complete'} as const
      }
    }
    throw Error('飞书已返回文档 ID，正文回读与待同步版本不一致。可再次核验，应用不会重复写入。')
  }
  async verify(id:string,version:string){
    if(this.store.get(id).privateMode)throw Error('当前会议处于敏感模式。')
    const record=this.status(id,version)
    if(!record?.documentId||!identifier.test(record.documentId))throw Error('同步尚未返回文档 ID，请在目标目录检查。')
    const doc=this.store.detail(id).documents.find(item=>item.id===version)
    if(!doc)throw Error('找不到要核验的本地纪要版本。')
    return this.confirmBody(id,version,record.documentId,documentChunks(doc.content).join(''),await this.token(this.settings()))
  }
  async publish(id:string,version:string,folder:string,reviewed:string,allowed:boolean){
    if(allowed!==true||this.store.get(id).privateMode)throw Error('当前会议未授权同步到飞书。')
    const config=this.settings()
    if(config.folder!==folder)throw Error('飞书目标目录已修改，请重新确认。')
    const doc=this.store.detail(id).documents.find(item=>item.id===version)
    if(!doc?.content.trim()||doc.content!==reviewed)throw Error('纪要版本已更新，请重新审阅。')
    const title=this.store.get(id).title.slice(0,160)+' · 纪要 v'+doc.version
    const chunks=documentChunks(doc.content)
    const blocks=chunks.map(content=>({block_type:2,text:{elements:[{text_run:{content}}]}}))
    const token=await this.token(config)
    if(this.settings().folder!==folder||this.settings().appId!==config.appId||!this.settings().enabled||this.store.get(id).privateMode||
      this.store.detail(id).documents.find(item=>item.id===version)?.content!==doc.content)throw Error('同步条件已变化，请重新确认。')
    const previous=this.status(id,version)
    if(previous?.status==='complete')return previous
    if(previous)throw Error('此版本有未确认的同步记录，请先检查目标目录。')
    const put=(document:string,status:FeishuReceipt['status'])=>this.store.db.prepare('INSERT OR REPLACE INTO feishu_sync VALUES(?,?,?,?)').run(id,version,document,status)
    put('','creating')
    let created
    try{created=await this.call('/docx/v1/documents',{folder_token:folder,title},token)}
    catch(error){
      // A definitive rejection is safe to retry. An ambiguous response keeps the receipt to prevent duplicates.
      if(error instanceof FeishuApiError&&([401,403,404,429].includes(error.status)||[1770001,1770039].includes(error.code??-1))){
        this.store.db.prepare('DELETE FROM feishu_sync WHERE meeting_id=? AND version_id=?').run(id,version)
      }
      throw error
    }
    const document=created.data?.document?.document_id
    if(typeof document!=='string'||!identifier.test(document))throw Error('新版文档 ID 未确认，请检查飞书目录。')
    put(document,'partial')
    const childrenPath='/docx/v1/documents/'+document+'/blocks/'+document+'/children?client_token='
    for(let index=0;index<blocks.length;index+=50){
      await this.call(childrenPath+(index?randomUUID():encodeURIComponent(version)),
        {index,children:blocks.slice(index,index+50)},token)
    }
    return this.confirmBody(id,version,document,chunks.join(''),token)
  }
}
