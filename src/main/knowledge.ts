import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, readdir, realpath } from 'node:fs/promises'
import { basename, extname, isAbsolute, join, relative, sep } from 'node:path'
import { Worker } from 'node:worker_threads'
import type { LocalFolder, Material, MaterialBrief, MaterialHit, MaterialPart, MaterialScope, ScreenshotAnalysis } from '../shared/types.ts'
import { now, type Store } from './database.ts'

export const materialTypes=['txt','md','csv','docx','pdf','xlsx','pptx','png','jpg','jpeg']
export const materialLimit=20*1024*1024
type Row = Record<string,unknown>
type Parse = (type:string,bytes:Buffer)=>Promise<MaterialPart[]>
const typeOf=(path:string)=>extname(path).slice(1).toLowerCase()
const within=(root:string,path:string)=>path.startsWith(root.endsWith(sep)?root:root+sep)
const errorText=(error:unknown)=>error instanceof Error?error.message:'未能处理此文件。'
const material=(row:Row):Material=>({
  id:String(row.id), folderId:row.folder_id as string|null, meetingId:row.meeting_id as string|null, path:String(row.path),
  name:String(row.name),type:String(row.type),size:Number(row.size),modified:Number(row.mtime),hash:String(row.hash),
  version:Number(row.version),importedAt:String(row.created_at),error:row.problem as string|null,notes:String(row.notes),included:!!row.included,
})
const folder=(row:Row):LocalFolder=>({id:String(row.id),path:String(row.path),exclusions:JSON.parse(String(row.exclusions)),
  scannedAt:row.scanned_at as string|null,error:row.error as string|null})
const fallbackScope:MaterialScope={mode:'meeting',folderIds:[],locked:false}
const metadata='id folder_id meeting_id path name type size mtime hash version created_at problem notes included'.split(' ').map(key=>'m.'+key).join(',')

function documentWorker<T>(type:string,bytes:Buffer,name?:string):Promise<T> {
  return new Promise((resolve,reject)=>{
    const worker=new Worker(join(__dirname,'document-parser.cjs'),{workerData:{type,bytes,name},resourceLimits:{maxOldGenerationSizeMb:128}})
    const timer=setTimeout(()=>{void worker.terminate();reject(Error('文件解析超时，请拆分文件后再试。'))},type==='pdf'&&process.platform==='win32'?95000:25000)
    worker.once('message',value=>{clearTimeout(timer);value.error?reject(Error(value.error)):resolve(value.parts)})
    worker.once('error',error=>{clearTimeout(timer);reject(error)})
    worker.once('exit',()=>{clearTimeout(timer);reject(Error('文件解析进程未返回结果。'))})
  })
}
export const parseInWorker=(type:string,bytes:Buffer)=>documentWorker<MaterialPart[]>(type,bytes)
export const parseWordInWorker=(name:string,bytes:Buffer)=>documentWorker<import('../shared/types.ts').WordLayout>('word-layout',bytes,name)

export async function readMaterial(path:string,root?:string) {
  const canonical=await realpath(path)
  if(root&&(!within(root,canonical)||canonical!==path))throw Error('文件超出授权范围。')
  const handle=await open(canonical,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
  try{
    const status=await handle.stat()
    if(!status.isFile())throw Error('请选择普通文件。')
    if(status.size>materialLimit)throw Error('文件超过 20 MB，无法解析。')
    if(root&&(await realpath(path))!==canonical)throw Error('文件路径已变更。')
    // Read a fixed bound so an expanding file cannot exhaust memory.
    const bytes=Buffer.alloc(status.size)
    for(let offset=0;offset<bytes.length;){
      const {bytesRead}=await handle.read(bytes,offset,bytes.length-offset,offset)
      if(!bytesRead)throw Error('文件正在被修改，请重试。')
      offset+=bytesRead
    }
    const after=await handle.stat()
    if(after.mtimeMs!==status.mtimeMs||after.size!==status.size)throw Error('文件正在被修改，请重试。')
    return bytes
  } finally {await handle.close()}
}

export class Knowledge {
  private revision=0
  private scanning=false
  private closed=false
  private timer?:ReturnType<typeof setInterval>
  constructor(private store:Store,private recording:()=>boolean,private parse:Parse=parseInWorker){}
  private get db(){return this.store.db}

  begin() {
    this.timer=setInterval(()=>{
      if(!this.recording()&&this.status().automatic)void this.scan().catch(()=>{})
    },60_000)
    this.timer.unref()
    if(this.status().automatic)void this.scan().catch(()=>{})
  }
  close(){this.closed=true;this.revision++;clearInterval(this.timer)}
  status(){
    const state=this.db.prepare('SELECT * FROM knowledge_settings').get()!
    return {enabled:!!state.enabled,automatic:!!state.automatic,folders:this.db.prepare('SELECT * FROM knowledge_folders ORDER BY path').all().map(folder),
      scanning:this.scanning}
  }
  settings(enabled:boolean,automatic:boolean){
    if(typeof enabled!=='boolean'||typeof automatic!=='boolean')throw Error('知识库设置无效。')
    this.db.prepare('UPDATE knowledge_settings SET enabled=?,automatic=?').run(Number(enabled),Number(automatic))
    if(!enabled)this.revision++
    else if(automatic)void this.scan().catch(()=>{})
  }
  async authorize(path:string){
    const actual=await realpath(path)
    if(!(await lstat(actual)).isDirectory())throw Error('请选择一个目录。')
    const used=this.status().folders
    if(used.some(item=>item.path===actual||within(item.path,actual)||within(actual,item.path)))throw Error('此目录已授权，或与已授权的目录重叠。')
    this.db.prepare('INSERT INTO knowledge_folders(id,path) VALUES(?,?)').run(randomUUID(),actual)
    void this.scan().catch(()=>{})
  }
  remove(folderId:string){
    this.revision++
    this.db.prepare('DELETE FROM knowledge_folders WHERE id=?').run(folderId)
  }
  exclude(folderId:string,entries:string[]){
    if(!Array.isArray(entries)||entries.length>50||entries.some(entry=>typeof entry!=='string'))throw Error('排除规则无效。')
    const cleaned=entries.map(entry=>entry.trim().split(sep).join('/').replace(/\/+$/,'')).filter(Boolean)
    if(cleaned.some(entry=>isAbsolute(entry)||entry.split('/').includes('..')))throw Error('请填写文件名、相对路径或扩展名，例如“归档/旧版”或“.csv”。')
    this.revision++
    this.store.transaction(()=>{
      this.db.prepare('UPDATE knowledge_folders SET exclusions=? WHERE id=?').run(JSON.stringify(cleaned),folderId)
      for(const row of this.db.prepare('SELECT id,path FROM materials WHERE folder_id=?').all(folderId)){
        if(this.excluded(String(row.path),cleaned))this.db.prepare('DELETE FROM materials WHERE id=?').run(row.id)
      }
    })
    void this.scan().catch(()=>{})
  }
  private excluded(path:string,rules:string[]){
    if(process.platform==='win32'){path=path.toLowerCase();rules=rules.map(x=>x.toLowerCase())}
    return rules.some(rule=>rule.startsWith('.')&&!rule.includes('/')?extname(path).toLowerCase()===rule.toLowerCase():
      path===rule||path.startsWith(rule+'/')||path.split('/').includes(rule))
  }

  async scan(force=false){
    if(this.closed||this.scanning||this.recording())return
    const state=this.status()
    if(!state.enabled)return
    this.scanning=true
    const revision=this.revision
    const stopped=()=>this.closed||revision!==this.revision||this.recording()
    try{
      for(const root of state.folders){
        if(stopped())break
        try{
          if((await realpath(root.path))!==root.path||!(await lstat(root.path)).isDirectory())throw Error('目录已移动或不可访问，请重新授权。')
          const seen=new Set<string>()
          const visit=async(directory:string):Promise<void>=>{
            if((await realpath(directory))!==directory)throw Error('目录结构已改变。')
            for(const item of await readdir(directory,{withFileTypes:true})){
              if(stopped())return
              if(item.name.startsWith('.')||item.isSymbolicLink())continue
              const path=join(directory,item.name), local=relative(root.path,path).split(sep).join('/')
              if(this.excluded(local,root.exclusions))continue
              if(item.isDirectory()){await visit(path);continue}
              if(!item.isFile()||!materialTypes.includes(typeOf(path)))continue
              const stat=await lstat(path).catch(()=>undefined)
              if(!stat?.isFile())continue
              seen.add(local)
              const previous=this.db.prepare('SELECT id,size,mtime,problem FROM materials WHERE folder_id=? AND path=?').get(root.id,local)
              if(!force&&previous&&!previous.problem&&previous.size===stat.size&&previous.mtime===stat.mtimeMs)continue
              let bytes:Buffer|undefined, parts:MaterialPart[]=[], problem:string|null=null
              try{
                if(stopped())return
                bytes=await readMaterial(path,root.path)
                if(stopped())return
                parts=await this.parse(typeOf(path),bytes)
              }catch(error){problem=errorText(error)}
              if(stopped())return
              this.save({folderId:root.id,path:local,name:item.name,type:typeOf(path),size:stat.size,modified:stat.mtimeMs,parts,problem,bytes})
            }
          }
          await visit(root.path)
          if(stopped())continue
          this.store.transaction(()=>{
            const remove=this.db.prepare('DELETE FROM materials WHERE id=?')
            for(const row of this.db.prepare('SELECT id,path FROM materials WHERE folder_id=?').all(root.id))if(!seen.has(String(row.path)))remove.run(row.id)
            this.db.prepare('UPDATE knowledge_folders SET scanned_at=?,error=NULL WHERE id=?').run(now(),root.id)
          })
        }catch(error){if(!stopped()){
          this.store.transaction(()=>{
            this.db.prepare('DELETE FROM materials WHERE folder_id=?').run(root.id)
            this.db.prepare('UPDATE knowledge_folders SET error=? WHERE id=?').run(errorText(error),root.id)
          })
        }}
      }
    } finally {this.scanning=false}
  }

  list(meetingId?:string,query=''):Material[]{
    if(meetingId)this.store.get(meetingId)
    else if(!this.status().enabled)return []
    const pattern=String(query).trim().slice(0,100)
    const sql=meetingId?'m.meeting_id=?':'m.folder_id IS NOT NULL'
    return this.db.prepare('SELECT '+metadata+' FROM materials m WHERE '+sql+
      " AND (?!='' AND (instr(lower(m.name),lower(?)) OR instr(lower(m.path),lower(?)) OR m.id IN (SELECT material_id FROM material_chunks WHERE instr(lower(content),lower(?))))) OR ("+sql+
      " AND ?='') ORDER BY m.created_at DESC LIMIT 250")
      .all(...(meetingId?[meetingId]:[]),pattern,pattern,pattern,pattern,...(meetingId?[meetingId]:[]),pattern).map(material)
  }
  private save(input:{folderId?:string;meetingId?:string;path:string;name:string;type:string;size:number;modified:number;
    parts:MaterialPart[];problem:string|null;bytes?:Buffer}):Material{
    const hash=input.bytes?createHash('sha256').update(input.bytes).digest('hex'):''
    return this.store.transaction(()=>{
      const previous=input.folderId
        ?this.db.prepare('SELECT * FROM materials WHERE folder_id=? AND path=?').get(input.folderId,input.path)
        :this.db.prepare('SELECT * FROM materials WHERE meeting_id=? AND name=? AND hash=?').get(input.meetingId!,input.name,hash)
      if(previous&&input.meetingId&&!previous.problem){
        if(input.path==='Notes'&&previous.path==='会议导入'){
          this.db.prepare('UPDATE materials SET path=? WHERE id=?').run(input.path,String(previous.id))
          return material({...previous,path:input.path})
        }
        return material(previous)
      }
      const latest=input.meetingId?Number(this.db.prepare('SELECT MAX(version) AS version FROM materials WHERE meeting_id=? AND name=?').get(input.meetingId,input.name)?.version??0):0
      const id=previous?String(previous.id):randomUUID()
      const version=previous?Number(previous.version)+Number(previous.hash!==hash||Boolean(previous.problem&&!input.problem)):latest+1
      this.db.prepare(`INSERT INTO materials(id,folder_id,meeting_id,path,name,type,size,mtime,hash,version,created_at,problem,original)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET size=excluded.size,mtime=excluded.mtime,hash=excluded.hash,
        version=excluded.version,created_at=excluded.created_at,problem=excluded.problem`)
        .run(id,input.folderId??null,input.meetingId??null,input.path,input.name,input.type,input.size,input.modified,hash,version,now(),
          input.problem,input.meetingId?input.bytes??null:null)
      this.db.prepare('DELETE FROM material_chunks WHERE material_id=?').run(id)
      const add=this.db.prepare('INSERT INTO material_chunks(material_id,location,content) VALUES(?,?,?)')
      for(const part of input.parts)for(let offset=0;offset<part.text.length;offset+=1000){
        add.run(id,part.location,part.text.slice(offset,offset+1150))
      }
      return material(this.db.prepare('SELECT * FROM materials WHERE id=?').get(id)!)
    })
  }
  async import(meetingId:string,name:string,bytes:Buffer,origin='会议导入'){
    this.store.get(meetingId)
    if(typeof name!=='string'||name.length>240)throw Error('文件名无效。')
    name=basename(name.replaceAll('\\','/')).replace(/[\x00-\x1f]/g,'')
    const type=typeOf(name)
    if(!materialTypes.includes(type)||!bytes.length||bytes.length>materialLimit)throw Error('请选择非空的受支持文件，大小不超过 20 MB。')
    let parts:MaterialPart[]=[],problem:string|null=null
    try{parts=await this.parse(type,bytes)}catch(error){problem=errorText(error)}
    if(this.closed)throw Error('应用正在关闭。')
    return this.save({meetingId,path:origin,name,type,size:bytes.length,modified:Date.now(),parts,problem,bytes})
  }
  importPath(meetingId:string,path:string){return readMaterial(path).then(bytes=>this.import(meetingId,basename(path),bytes))}
  async retry(meetingId:string,id:string){
    const row=this.db.prepare('SELECT type,original FROM materials WHERE id=? AND meeting_id=? AND problem IS NOT NULL').get(id,meetingId)
    if(!(row?.original instanceof Uint8Array))throw Error('没有可重试的文件。')
    const bytes=Buffer.from(row.original)
    let parts:MaterialPart[]=[],problem:string|null=null
    try{parts=await this.parse(String(row.type),bytes)}catch(error){problem=errorText(error)}
    if(this.closed)throw Error('应用正在关闭。')
    const current=this.db.prepare('SELECT * FROM materials WHERE id=? AND meeting_id=? AND problem IS NOT NULL').get(id,meetingId)
    if(!current)throw Error('文件已移除或已解析。')
    return this.save({meetingId,name:String(current.name),path:String(current.path),size:bytes.length,type:String(current.type),
      modified:Number(current.mtime),parts,problem,bytes})
  }
  async reuse(meetingId:string,id:string){
    const row=this.db.prepare('SELECT * FROM materials WHERE id=?').get(id)
    if(!row)throw Error('资料不存在。')
    if(row.meeting_id)return this.import(meetingId,String(row.name),Buffer.from(row.original as Uint8Array),'从历史会议复制')
    const root=this.status().folders.find(item=>item.id===row.folder_id)
    if(!root||!this.status().enabled)throw Error('目录已取消授权。')
    const revision=this.revision
    const bytes=await readMaterial(join(root.path,String(row.path)),root.path)
    if(this.closed||revision!==this.revision)throw Error('目录授权已发生变化。')
    return this.import(meetingId,String(row.name),bytes,'从本地资料库复制')
  }
  update(meetingId:string,id:string,notes:string,included:boolean){
    if(typeof notes!=='string'||typeof included!=='boolean')throw Error('资料设置无效。')
    if(!this.db.prepare('UPDATE materials SET notes=?,included=? WHERE meeting_id=? AND id=?').run(notes.trim().slice(0,3000),Number(included),meetingId,id).changes)throw Error('资料不存在。')
  }
  delete(meetingId:string,id:string){this.db.prepare('DELETE FROM materials WHERE meeting_id=? AND id=?').run(meetingId,id)}
  open(id:string,meetingId?:string){
    const row=this.db.prepare('SELECT * FROM materials WHERE id=?').get(id)
    if(!row||(!row.meeting_id&&!this.status().enabled)||(meetingId&&row.meeting_id!==meetingId&&!this.inScope(meetingId,material(row))))throw Error('资料超出当前范围。')
    const parts=this.db.prepare('SELECT location,content AS text FROM material_chunks WHERE material_id=? ORDER BY key LIMIT 100').all(id) as unknown as MaterialPart[]
    const image=['png','jpg','jpeg'].includes(String(row.type))&&row.original instanceof Uint8Array
      ?'data:image/'+(row.type==='png'?'png':'jpeg')+';base64,'+Buffer.from(row.original).toString('base64'):undefined
    const analysis=this.db.prepare('SELECT data FROM material_vision WHERE id=?').get(id)
    return {material:material(row),parts,image,vision:analysis?JSON.parse(String(analysis.data)) as ScreenshotAnalysis:undefined}
  }
  scope(id:string,next?:MaterialScope):MaterialScope{
    this.store.get(id)
    const row=this.db.prepare('SELECT * FROM material_scopes WHERE meeting_id=?').get(id)
    const authorized=new Set(this.status().folders.map(item=>item.id))
    const current:MaterialScope=row?{mode:row.mode as MaterialScope['mode'],folderIds:(JSON.parse(String(row.folder_ids)) as string[]).filter(id=>authorized.has(id)),locked:!!row.locked}:fallbackScope
    if(!next)return current
    if(!['meeting','library','mixed'].includes(next.mode)||!Array.isArray(next.folderIds)||typeof next.locked!=='boolean')throw Error('资料范围无效。')
    const ids=[...new Set(next.folderIds.filter(item=>authorized.has(item)))]
    if(current.locked&&(current.mode!==next.mode||JSON.stringify(current.folderIds)!==JSON.stringify(ids)))throw Error('请先解锁资料范围。')
    this.db.prepare('INSERT OR REPLACE INTO material_scopes VALUES(?,?,?,?)').run(id,next.mode,JSON.stringify(ids),Number(next.locked))
    return {...next,folderIds:ids}
  }
  private inScope(id:string,item:Material){
    const scope=this.scope(id)
    if(item.meetingId===id)return scope.mode!=='library'&&item.included
    return scope.mode!=='meeting'&&this.status().enabled&&!!item.folderId&&scope.folderIds.includes(item.folderId)
  }
  consentScope(id:string){
    const scope=this.scope(id), status=this.status()
    const dirs=status.enabled&&scope.mode!=='meeting'?status.folders.filter(item=>scope.folderIds.includes(item.id)):[]
    const own=scope.mode!=='library'?this.db.prepare('SELECT id,version,hash,name FROM materials WHERE meeting_id=? AND included=1 ORDER BY id').all(id):[]
    const folders=dirs.map(item=>({id:item.id,path:item.path,exclusions:item.exclusions,
      files:this.db.prepare('SELECT id,version,hash FROM materials WHERE folder_id=? ORDER BY id').all(item.id)}))
    const token=createHash('sha256').update(JSON.stringify([scope.mode,folders,own.map(item=>[item.id,item.version,item.hash])])).digest('hex')
    return {token,labels:[...dirs.map(item=>item.path),...own.map(item=>String(item.name))]}
  }
  search(id:string,query=''):MaterialHit[]{
    const meeting=this.store.get(id), scope=this.scope(id)
    const folders=this.status().enabled&&scope.mode!=='meeting'?scope.folderIds:[]
    const term=String(query).trim().slice(0,140)
    const words=term.split(/\s+/).filter(Boolean)
    const fts=words.filter(word=>word.length>=3).map(word=>'"'+word.replaceAll('"','""')+'"').join(' OR ')
    const shortlist=fts?this.db.prepare('SELECT rowid FROM material_fts WHERE material_fts MATCH ? LIMIT 300').all(fts).map(row=>Number(row.rowid)):[]
    const ranked=this.db.prepare(`SELECT ${metadata},c.key,c.location,c.content FROM material_chunks c JOIN materials m ON m.id=c.material_id
      WHERE (m.meeting_id=? AND m.included=1) OR m.folder_id IN (SELECT value FROM json_each(?)) ORDER BY m.created_at DESC,c.key LIMIT 6000`)
      .all(scope.mode==='library'?'':id,JSON.stringify(folders))
    const match=new Set(shortlist)
    const identity=[meeting.project,meeting.company].filter(Boolean).map(word=>word.toLowerCase())
    return ranked.flatMap(row=>{
      const title=(String(row.name)+' '+String(row.path)).toLowerCase(), content=String(row.content).toLowerCase()
      const relevance=words.reduce((score,word)=>score+(title.includes(word.toLowerCase())?4:content.includes(word.toLowerCase())?1:0),0)+(match.has(Number(row.key))?1:0)
      if(term&&!relevance)return []
      const rank=(row.meeting_id?30:0)+(identity.some(word=>title.includes(word))?10:0)+relevance*3
      return [{rank,hit:{id:String(row.key),materialId:String(row.id),name:String(row.name),location:String(row.location),
        text:String(row.content),version:Number(row.version),modified:Number(row.mtime)}}]
    }).sort((a,b)=>b.rank-a.rank).slice(0,24).map(item=>item.hit)
  }
  noteHighlights(id:string):MaterialHit[]{
    if(this.scope(id).mode==='library')return []
    return this.db.prepare(`SELECT m.id,m.name,m.version,m.mtime,c.key,c.location,c.content
      FROM material_chunks c JOIN materials m ON m.id=c.material_id
      WHERE m.meeting_id=? AND m.included=1 AND m.path='Notes' ORDER BY m.created_at DESC,c.key LIMIT 8`).all(id)
      .map(row=>({id:String(row.key),materialId:String(row.id),name:String(row.name),location:String(row.location),
        text:String(row.content),version:Number(row.version),modified:Number(row.mtime)}))
  }
  validateEvidence(meetingId:string,requested:MaterialHit[]){
    if(!Array.isArray(requested)||!requested.length||requested.length>10)throw Error('请选择 1 到 10 个资料片段。')
    return requested.map(item=>{
      if(!item||typeof item.id!=='string'||!/^\d+$/.test(item.id))throw Error('引用片段无效。')
      const row=this.db.prepare('SELECT '+metadata+',c.key,c.location,c.content FROM material_chunks c JOIN materials m ON m.id=c.material_id WHERE c.key=?').get(item.id)
      if(!row||row.id!==item.materialId||row.version!==item.version||row.content!==item.text||!this.inScope(meetingId,material(row)))throw Error('资料或范围已更新，请重新选择片段。')
      return {id:String(row.key),materialId:String(row.id),name:String(row.name),location:String(row.location),text:String(row.content),
        version:Number(row.version),modified:Number(row.mtime)}
    })
  }
  brief(id:string):MaterialBrief|null {
    const row=this.db.prepare('SELECT data FROM material_briefs WHERE meeting_id=?').get(id)
    return row?JSON.parse(String(row.data)):null
  }
  saveBrief(id:string,brief:MaterialBrief){this.db.prepare('INSERT OR REPLACE INTO material_briefs VALUES(?,?)').run(id,JSON.stringify(brief))}
  saveVision(id:string,analysis:ScreenshotAnalysis){this.db.prepare('INSERT OR REPLACE INTO material_vision VALUES(?,?)').run(id,JSON.stringify(analysis))}
}
