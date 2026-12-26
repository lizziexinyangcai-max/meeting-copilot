import {contextualWords,candidates,entriesFor,termsFor} from '../shared/hotwords.ts'
import { agendaLines } from '../shared/diligence.ts'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import type { ChatMessage, CitationMap, DictionaryEntry, DocMode, GeneratedDocument, LiveInsights, Meeting, MeetingDetail, MeetingFields, SearchResult, Segment, Settings, Source, Template } from '../shared/types.ts'
import { builtins } from './templates.ts'
import { normalizeWordLayout } from './word-template.ts'
import { deepseek, doubao } from '../shared/provider-presets.ts'
import { agentSchema, knowledgeSchema, modelSchema, visionSchema, connectorSchema } from './knowledge-schema.ts'
import { transcriptText } from '../shared/transcript.ts'

export type AudioChunk = { meetingId: string; source: Source; startFrame: number; frames: number }
export const currentSchema = 8
export const emptyInsights = ():LiveInsights => ({topics:[],questions:[],updatedAt:null})
export interface InsightRecord extends LiveInsights { processed: Record<string,string>; summaryFingerprints?:Record<string,string>; notesFingerprint?:string }
export const now = () => new Date().toISOString()
export const defaults: Settings = {
  asr: {...doubao,hasKey:false},
  llm: {baseUrl:deepseek.baseUrl,model:deepseek.model,hasKey:false},
  chatModel:deepseek.chatModel, liveTranscribe:false, theme:'system',
}
type DataRow = { data: string }
const decode = <T>(row: unknown): T => JSON.parse((row as DataRow).data)
const sources = new Set(['mic','system','import'])
const tableColumns = ['title','company','industry','type','startedAt','location','interviewee','participants','tags','background','goal','project','templateId'] as const

export class Store {
  db: DatabaseSync
  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;')
    const version = (this.db.prepare('PRAGMA user_version').get() as {user_version:number}).user_version
    if (version > currentSchema) throw Error('该数据库来自较新版本。')
    if (version === 0) this.db.exec(`
      BEGIN;
      CREATE TABLE meetings(id TEXT PRIMARY KEY, data TEXT NOT NULL, updated TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', warning TEXT NOT NULL DEFAULT '');
      CREATE TABLE audio(meeting_id TEXT REFERENCES meetings(id) ON DELETE CASCADE, source TEXT, frame INTEGER, frames INTEGER,
        PRIMARY KEY(meeting_id,source,frame));
      CREATE TABLE segments(meeting_id TEXT REFERENCES meetings(id) ON DELETE CASCADE, id TEXT, start INTEGER, scope TEXT, data TEXT,
        PRIMARY KEY(meeting_id,id));
      CREATE INDEX segment_time ON segments(meeting_id,start);
      CREATE INDEX segment_scope ON segments(meeting_id,scope);
      CREATE TABLE asr_jobs(meeting_id TEXT REFERENCES meetings(id) ON DELETE CASCADE, scope TEXT, status TEXT, PRIMARY KEY(meeting_id,scope));
      CREATE TABLE documents(meeting_id TEXT REFERENCES meetings(id) ON DELETE CASCADE, id TEXT, version INTEGER, data TEXT, PRIMARY KEY(meeting_id,id));
      CREATE TABLE chats(meeting_id TEXT REFERENCES meetings(id) ON DELETE CASCADE, id TEXT, data TEXT, PRIMARY KEY(meeting_id,id));
      CREATE TABLE templates(id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE dictionary(id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE settings(id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
      CREATE VIRTUAL TABLE search USING fts5(meeting_id UNINDEXED, kind UNINDEXED, item_id UNINDEXED,
        content, timestamp UNINDEXED, source UNINDEXED, tokenize='trigram');
      PRAGMA user_version=1;
      COMMIT;
    `)
    if (version < 2) this.db.exec(`
      BEGIN;
      CREATE TABLE live_insights(meeting_id TEXT PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE, data TEXT NOT NULL);
      PRAGMA user_version=2;
      COMMIT;
    `)
    if (version < 3) this.db.exec(knowledgeSchema)
    if (version < 4) this.db.exec(agentSchema)
    if (version < 5) this.db.exec(modelSchema)
    if (version < 6) this.db.exec(visionSchema)
    if (version < 7) this.db.exec(connectorSchema)
    if (version < 8) this.db.exec(`
      BEGIN;
      CREATE TABLE file_asr_tasks(meeting_id TEXT, scope TEXT, request_id TEXT NOT NULL,
        PRIMARY KEY(meeting_id,scope),
        FOREIGN KEY(meeting_id,scope) REFERENCES asr_jobs(meeting_id,scope) ON DELETE CASCADE);
      PRAGMA user_version=8;
      COMMIT;
    `)
    // Optional editor state. Keep the original Markdown readable by older releases.
    // Older writers also invalidate stale layout before writing the note.
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS recording_parts(
        meeting_id TEXT REFERENCES meetings(id) ON DELETE CASCADE, first INTEGER NOT NULL,
        frames INTEGER NOT NULL, name TEXT NOT NULL, PRIMARY KEY(meeting_id,first));
      CREATE TABLE IF NOT EXISTS note_layout(
        meeting_id TEXT PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE, data TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS invalidate_note_layout AFTER UPDATE OF note ON meetings
        BEGIN DELETE FROM note_layout WHERE meeting_id=NEW.id; END;
    `)
  }
  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try { const result = fn(); this.db.exec('COMMIT'); return result }
    catch (error) { this.db.exec('ROLLBACK'); throw error }
  }
  get(id: string): Meeting {
    const row = this.db.prepare('SELECT data FROM meetings WHERE id=?').get(id)
    if (!row) throw Error('会议不存在。')
    return decode<Meeting>(row)
  }
  list(): Meeting[] {
    return this.db.prepare('SELECT data FROM meetings ORDER BY updated DESC, rowid DESC').all().map(decode<Meeting>)
  }
  create(fields: MeetingFields): MeetingDetail {
    const data = this.fields(fields)
    const title = data.title?.trim()
    if (!title) throw Error('请输入会议标题。')
    const meeting: Meeting = {
      title, company:'', industry:'', type:'项目路演', startedAt:now(), location:'', interviewee:'',
      participants:'', tags:'', background:'', project:'', templateId:'pitch', privateMode:false,
      ...data, id:randomUUID(), durationMs:0, status:'new', starred:false, archived:false, updatedAt:now(),
    }
    return this.transaction(() => {
      this.db.prepare('INSERT INTO meetings(id,data,updated) VALUES(?,?,?)').run(meeting.id,JSON.stringify(meeting),meeting.updatedAt)
      this.indexMeeting(meeting)
      return this.detail(meeting.id)
    })
  }
  fields(input: Partial<MeetingFields>): Partial<MeetingFields> {
    const safe: Partial<MeetingFields> = {}
    for (const key of tableColumns) if (typeof input[key] === 'string') safe[key] = input[key].trim()
    if(input.agenda!==undefined){
      if(!Array.isArray(input.agenda)||input.agenda.some(x=>typeof x?.text!=='string'||typeof x.done!=='boolean'||/[\r\n]/.test(x.text)))throw Error('问题清单格式无效。')
      safe.agenda=agendaLines(input.agenda.map(x=>x.text).join('\n'),input.agenda)
    }
    if (typeof input.privateMode === 'boolean') safe.privateMode = input.privateMode
    return safe
  }
  update(id: string, patch: Partial<Meeting>, reindex = false): Meeting {
    const next = {...this.get(id), ...patch, id, updatedAt:now()}
    if (!next.title.trim()) throw Error('请输入会议标题。')
    const save = () => {
      this.db.prepare('UPDATE meetings SET data=?, updated=? WHERE id=?').run(JSON.stringify(next),next.updatedAt,id)
      if (reindex) this.indexMeeting(next)
      return next
    }
    return reindex ? this.transaction(save) : save()
  }
  touch(id: string) {
    const meeting = this.get(id)
    meeting.updatedAt = now()
    this.db.prepare('UPDATE meetings SET data=?,updated=? WHERE id=?').run(JSON.stringify(meeting),meeting.updatedAt,id)
  }
  warning(id: string, message: string) {
    this.db.prepare('UPDATE meetings SET warning=? WHERE id=?').run(message,id)
  }
  recordingParts(id:string) {
    return this.db.prepare('SELECT first,frames,name FROM recording_parts WHERE meeting_id=? ORDER BY first').all(id) as
      {first:number;frames:number;name:string}[]
  }
  recordings(id:string):import('../shared/types.ts').RecordingPart[] {
    const metadata=new Map(this.recordingParts(id).map(row=>[row.first,row]))
    const spans:{first:number;end:number;expected?:number;name:string}[]=[]
    for(const chunk of this.audio(id,'import')){
      const last=spans.at(-1), row=metadata.get(chunk.startFrame)
      const end=chunk.startFrame+chunk.frames
      if(!row&&last&&chunk.startFrame===last.end&&(!last.expected||last.end<last.expected))last.end=end
      else spans.push({first:chunk.startFrame,end,name:row?.name??'历史导入录音',expected:row&&chunk.startFrame+row.frames})
    }
    const jobs=this.scopes(id).filter(j=>j.scope.startsWith('import:')).map(j=>{
      const [,start,end]=j.scope.split(':')
      return {start:Number(start),end:Number(end),status:j.status}
    }).sort((a,b)=>a.start-b.start)
    return spans.map(({first,end,name,expected})=>{
      let cursor=first,failed=false,some=false
      for(const job of jobs){
        if(job.start>=end)break
        if(job.end<=first)continue
        if(job.status==='failed')failed=true
        if(job.status!=='done')continue
        some=true
        if(job.start<=cursor)cursor=Math.max(cursor,job.end)
      }
      return {name,startMs:Math.round(first/16),durationMs:Math.round((end-first)/16),
        state:expected&&expected!==end?'导入未完成':cursor>=end?'已转写':failed?'待重试':some?'已部分转写':'待转写'}
    })
  }
  detail(id: string): MeetingDetail {
    const meeting = this.get(id)
    const row = this.db.prepare('SELECT note,warning FROM meetings WHERE id=?').get(id) as {note:string;warning:string}
    const found = this.db.prepare('SELECT DISTINCT source FROM audio WHERE meeting_id=?').all(id)
    return {
      recordings:found.some(row=>row.source==='import')?this.recordings(id):[],
      meeting, notes:row.note, warning:row.warning,
      noteLayout:(this.db.prepare('SELECT data FROM note_layout WHERE meeting_id=?').get(id) as DataRow|undefined)?.data,
      materialCount:Number(this.db.prepare('SELECT COUNT(*) AS n FROM materials WHERE meeting_id=?').get(id)?.n??0),
      segments:this.segments(id),
      insights:this.insights(id),
      documents:this.db.prepare('SELECT data FROM documents WHERE meeting_id=? ORDER BY version DESC').all(id).map(decode<GeneratedDocument>),
      chats:this.db.prepare('SELECT data FROM chats WHERE meeting_id=? ORDER BY rowid').all(id).map(decode<ChatMessage>),
      sources:found.map(row=>row.source as Source),
    }
  }
  delete(id: string) {
    this.transaction(() => {
      this.db.prepare('DELETE FROM search WHERE meeting_id=?').run(id)
      this.db.prepare('DELETE FROM meetings WHERE id=?').run(id)
    })
  }
  note(id: string, text: string,layout?:string) {
    if(layout!==undefined&&(typeof layout!=='string'||JSON.parse(layout)?.type!=='doc'))throw Error('无法保存文档结构。')
    this.transaction(() => {
      this.db.prepare('UPDATE meetings SET note=? WHERE id=?').run(text,id)
      if(layout)this.db.prepare('INSERT INTO note_layout(meeting_id,data) VALUES(?,?)').run(id,layout)
      this.touch(id)
    })
  }
  segments(id:string):Segment[] {
    return this.db.prepare('SELECT data FROM segments WHERE meeting_id=? ORDER BY start,id').all(id).map(decode<Segment>)
  }
  insightRecord(id:string):InsightRecord {
    const row=this.db.prepare('SELECT data FROM live_insights WHERE meeting_id=?').get(id)
    return row ? decode<InsightRecord>(row) : {...emptyInsights(),processed:{}}
  }
  insights(id:string):LiveInsights {
    const {topics,questions,updatedAt,versions,findings,usedMaterials}=this.insightRecord(id)
    return {topics,questions,updatedAt,...(versions?{versions}:{}),...(findings?{findings}:{}),...(usedMaterials?{usedMaterials}:{})}
  }
  saveInsights(id:string,record:InsightRecord) {
    this.db.prepare('INSERT OR REPLACE INTO live_insights VALUES(?,?)').run(id,JSON.stringify(record))
  }
  saveTranslations(meetingId:string, translations:{id:string;original:string;text:string}[]) {
    return this.transaction(()=>{
      const read=this.db.prepare('SELECT data FROM segments WHERE meeting_id=? AND id=?')
      const write=this.db.prepare('UPDATE segments SET data=? WHERE meeting_id=? AND id=?')
      let changes=0
      for(const {id,original,text} of translations){
        const row=read.get(meetingId,id)
        if(!row)continue
        const segment=decode<Segment>(row)
        if(transcriptText(segment)!==original || segment.translation?.original===original)continue
        segment.translation={original,text}
        changes+=Number(write.run(JSON.stringify(segment),meetingId,id).changes)
      }
      return changes
    })
  }
  saveVoices(meetingId:string,identified:{part:Segment;voice?:string}[]){
    return this.transaction(()=>{
      const read=this.db.prepare('SELECT data FROM segments WHERE meeting_id=? AND id=?')
      const write=this.db.prepare('UPDATE segments SET data=? WHERE meeting_id=? AND id=?')
      let updates=0
      for(const {part,voice} of identified){
        const {id,speaker}=part
        const row=read.get(meetingId,id)
        if(!row)continue
        const segment=decode<Segment>(row)
        if(segment.source!==part.source||segment.startMs!==part.startMs||segment.endMs!==part.endMs||
           segment.speaker?.id!==speaker?.id||segment.speaker?.groupStartMs!==speaker?.groupStartMs)continue
        const local=voice?'matched':'uncertain'
        if(segment.speaker?.voice===voice&&segment.speaker?.local===local)continue
        segment.speaker={id:speaker?.id??'',groupStartMs:speaker?.groupStartMs??part.startMs,voice,local}
        updates+=Number(write.run(JSON.stringify(segment),meetingId,id).changes)
      }
      return updates
    })
  }
  addAudio(chunk: AudioChunk) {
    if (!sources.has(chunk.source) || !Number.isSafeInteger(chunk.startFrame) || chunk.startFrame < 0 || !Number.isSafeInteger(chunk.frames) || chunk.frames <= 0) throw Error('无效的录音分段。')
    this.db.prepare('INSERT OR IGNORE INTO audio VALUES(?,?,?,?)').run(chunk.meetingId,chunk.source,chunk.startFrame,chunk.frames)
  }
  audio(id: string, source?: Source): AudioChunk[] {
    const sql = 'SELECT meeting_id AS meetingId, source, frame AS startFrame, frames FROM audio WHERE meeting_id=?'
    const rows = source ? this.db.prepare(sql+' AND source=? ORDER BY frame').all(id,source) : this.db.prepare(sql+' ORDER BY source,frame').all(id)
    return rows as AudioChunk[]
  }
  scopes(id: string): {scope:string;status:string}[] {
    return this.db.prepare('SELECT scope,status FROM asr_jobs WHERE meeting_id=?').all(id) as {scope:string;status:string}[]
  }
  scopeStatus(id: string, scope: string) {
    return this.db.prepare('SELECT status FROM asr_jobs WHERE meeting_id=? AND scope=?').get(id,scope)?.status
  }
  fileTask(id:string,scope:string) {
    const task=this.db.prepare('SELECT request_id FROM file_asr_tasks WHERE meeting_id=? AND scope=?').get(id,scope)
    return task?.request_id as string|undefined
  }
  saveFileTask(id:string,scope:string,requestId?:string) {
    if(requestId)this.db.prepare('INSERT OR REPLACE INTO file_asr_tasks VALUES(?,?,?)').run(id,scope,requestId)
    else this.db.prepare('DELETE FROM file_asr_tasks WHERE meeting_id=? AND scope=?').run(id,scope)
  }
  // Re-plan unsubmitted failures at the newly selected provider's batch size.
  releaseEmptyScope(id:string,scope:string) {
    return this.db.prepare(`DELETE FROM asr_jobs WHERE meeting_id=? AND scope=? AND status!='done'
      AND NOT EXISTS(SELECT 1 FROM segments WHERE meeting_id=? AND scope=?)
      AND NOT EXISTS(SELECT 1 FROM file_asr_tasks WHERE meeting_id=? AND scope=?)`)
      .run(id,scope,id,scope,id,scope).changes>0
  }
  setScopeStatus(id: string, scope: string, status: string) {
    if(status==='done')this.saveFileTask(id,scope)
    this.db.prepare('INSERT INTO asr_jobs VALUES(?,?,?) ON CONFLICT(meeting_id,scope) DO UPDATE SET status=excluded.status').run(id,scope,status)
  }
  appendLiveSegment(id: string, scope: string, part: Segment) {
    return this.transaction(() => {
      const inserted = this.db.prepare('INSERT OR IGNORE INTO segments VALUES(?,?,?,?,?)').run(id,part.id,part.startMs,scope,JSON.stringify(part))
      if (!inserted.changes) return false
      this.index(id,'segment',part.id,part.raw,part.startMs,part.source)
      this.touch(id)
      return true
    })
  }
  closeLiveScope(id: string, live: string, scope: string) {
    this.transaction(() => {
      this.db.prepare('UPDATE segments SET scope=? WHERE meeting_id=? AND scope=?').run(scope,id,live)
      this.setScopeStatus(id,scope,'done')
    })
  }
  upsertSegments(meetingId: string, scope: string, incoming: Segment[], span?: {source:Source;startMs:number;endMs:number}) {
    this.transaction(() => {
      const rows = this.db.prepare('SELECT data FROM segments WHERE meeting_id=? AND scope=?').all(meetingId,scope).map(decode<Segment>)
      const protectedRows = rows.some(row=>row.corrected !== null || row.starred || row.speakerName)
      if (protectedRows) {
        this.setScopeStatus(meetingId,scope,'done')
        return
      }
      for (const row of rows) this.unindex(meetingId,'segment',row.id)
      this.db.prepare('DELETE FROM segments WHERE meeting_id=? AND scope=?').run(meetingId,scope)
      const preserved: Segment[] = []
      if (span) {
        const stale = this.db.prepare('SELECT data FROM segments WHERE meeting_id=? AND scope LIKE ? AND start>=? AND start<?')
          .all(meetingId,'live:'+span.source+':%',span.startMs,span.endMs).map(decode<Segment>)
        for (const part of stale) {
          if (part.corrected!==null || part.starred || part.speakerName) {
            preserved.push(part)
            this.db.prepare('UPDATE segments SET scope=? WHERE meeting_id=? AND id=?').run(scope,meetingId,part.id)
          } else {
            this.unindex(meetingId,'segment',part.id)
            this.db.prepare('DELETE FROM segments WHERE meeting_id=? AND id=?').run(meetingId,part.id)
          }
        }
      }

      const insert = this.db.prepare('INSERT INTO segments VALUES(?,?,?,?,?)')
      for (const segment of incoming) {
        if (preserved.some(part=>part.startMs < segment.endMs && part.endMs > segment.startMs)) continue
        insert.run(meetingId,segment.id,segment.startMs,scope,JSON.stringify(segment))
        this.index(meetingId,'segment',segment.id,segment.raw,segment.startMs,segment.source)
      }
      this.setScopeStatus(meetingId,scope,'done')
      this.touch(meetingId)
    })
  }
  editSegment(id: string, segmentId: string, corrected: string | null, starred: boolean, speakerName?:string) {
    this.transaction(() => {
      const row = this.db.prepare('SELECT data FROM segments WHERE meeting_id=? AND id=?').get(id,segmentId)
      if (!row) throw Error('片段不存在。')
      const entry = {...decode<Segment>(row),corrected,starred}
      if(typeof speakerName==='string')entry.speakerName=speakerName.trim().slice(0,80)||undefined
      if(entry.translation?.original!==transcriptText(entry))delete entry.translation
      this.db.prepare('UPDATE segments SET data=? WHERE meeting_id=? AND id=?').run(JSON.stringify(entry),id,segmentId)
      this.unindex(id,'segment',segmentId)
      this.index(id,'segment',segmentId,entry.corrected ?? entry.raw,entry.startMs,entry.source)
      this.touch(id)
    })
  }
  addDocument(id: string, document: Omit<GeneratedDocument,'id'|'version'|'createdAt'>) {
    return this.transaction(() => {
      const version = Number(this.db.prepare('SELECT COALESCE(MAX(version),0)+1 AS n FROM documents WHERE meeting_id=?').get(id)?.n)
      const entry = {...document,id:randomUUID(),version,createdAt:now()}
      this.db.prepare('INSERT INTO documents VALUES(?,?,?,?)').run(id,entry.id,version,JSON.stringify(entry))
      this.index(id,'doc',entry.id,entry.content)
      this.touch(id)
      return entry
    })
  }
  editDocument(id: string, docId: string, content: string, citations: string[], evidence: CitationMap) {
    const row = this.db.prepare('SELECT data FROM documents WHERE meeting_id=? AND id=?').get(id,docId)
    if (!row) throw Error('纪要不存在。')
    const old = decode<GeneratedDocument>(row)
    this.addDocument(id,{templateId:old.templateId,mode:old.mode as DocMode,content,model:old.model,citations,evidence,wordLayout:old.wordLayout})
  }
  chat(id: string, role: ChatMessage['role'], content: string, citations: string[] = [], evidence: CitationMap = {},general=false) {
    const message: ChatMessage = {id:randomUUID(),role,content,citations,evidence,...(general?{general:true}:{})}
    this.db.prepare('INSERT INTO chats VALUES(?,?,?)').run(id,message.id,JSON.stringify(message))
  }
  templates(): Template[] {
    return [...builtins, ...this.db.prepare('SELECT data FROM templates ORDER BY rowid').all().map(decode<Template>)]
  }
  saveTemplate(template: Template) {
    if (!template.name.trim() || !template.prompt.trim()) throw Error('请输入模板名称和指令。')
    if(template.prompt.length>72000)throw Error('模板指令不得超过 72,000 字符。')
    const id = builtins.some(builtin=>builtin.id === template.id) ? randomUUID() : template.id || randomUUID()
    this.db.prepare('INSERT OR REPLACE INTO templates VALUES(?,?)').run(id,JSON.stringify({...template,id,builtin:false,wordLayout:normalizeWordLayout(template.wordLayout)}))
  }
  dictionary(): DictionaryEntry[] {
    return this.db.prepare('SELECT data FROM dictionary ORDER BY rowid').all().map(decode<DictionaryEntry>)
  }
  saveDictionary(entries: DictionaryEntry[]) {
    this.transaction(() => {
      const save = this.db.prepare('INSERT OR REPLACE INTO dictionary VALUES(?,?)')
      for (const entry of entries) {
        const term = entry.term.trim()
        if (!term) continue
        const id = entry.id || randomUUID()
        save.run(id,JSON.stringify({...entry,id,term}))
      }
    })
  }
  terms(project: string): string[] {
    const list=this.dictionary().sort((a,b)=>Number(!!b.project)-Number(!!a.project))
    return [...new Set(termsFor(list,project))]
  }
  private vocabulary(project:string){
    const row=this.db.prepare("SELECT data FROM agent_policies WHERE scope='asr-terms' AND key=?").get(project)
    return row?decode<{auto:boolean;blocked:string[]}>(row):{auto:false,blocked:[] as string[]}
  }
  private writeVocabulary(project:string,value:{auto:boolean;blocked:string[]}){
    this.db.prepare("INSERT OR REPLACE INTO agent_policies VALUES('asr-terms',?,?)").run(project,JSON.stringify(value))
  }
  setLearning(id:string,project:string,enabled:boolean){
    const m=this.get(id)
    if(!project||m.project!==project||typeof enabled!=='boolean'||(enabled&&m.privateMode))throw Error('请先确认当前会议的关联项目。')
    this.writeVocabulary(project,{...this.vocabulary(project),auto:enabled})
  }
  deleteTerm(id:string){
    const item=this.dictionary().find(x=>x.id===id)
    if(item?.project&&item.category==='自动学习'){
      const policy=this.vocabulary(item.project)
      this.writeVocabulary(item.project,{...policy,blocked:[...new Set([...policy.blocked,item.term])]})
    }
    this.db.prepare('DELETE FROM dictionary WHERE id=?').run(id)
  }
  contextualTerms(id:string){
    const m=this.get(id)
    const manual=m.privateMode?[]:this.terms(m.project)
    const enabled=!m.privateMode&&this.getSettings().contextHotwords!==false
    const fallback={manual,enabled,packs:[] as string[],extra:[] as string[]}
    if(!enabled)return fallback
    try{
      const topic=[m.industry,m.title,m.tags,m.goal,m.project].join(' ')
      const scope=this.db.prepare('SELECT mode FROM material_scopes WHERE meeting_id=?').get(id)
      const files=scope?.mode==='library'?[]:this.db.prepare(`
        SELECT name,notes,(SELECT group_concat(sample,char(10)) FROM
          (SELECT substr(content,1,900) AS sample FROM material_chunks
           WHERE material_id=m.id ORDER BY key LIMIT 4)) AS excerpt
        FROM materials m WHERE meeting_id=? AND included=1 AND problem IS NULL
        AND NOT EXISTS(SELECT 1 FROM materials newer WHERE newer.meeting_id=m.meeting_id
          AND newer.name=m.name AND newer.version>m.version)
        ORDER BY created_at DESC LIMIT 12`).all(id)
      const material=[m.background.slice(0,4000),...(m.agenda??[]).map(a=>a.text),
        ...files.map(f=>[f.name,f.notes,f.excerpt].join(' '))].join('\n').slice(0,60000)
      const recent=this.db.prepare('SELECT data FROM segments WHERE meeting_id=? ORDER BY start DESC LIMIT 100')
        .all(id).reverse().map(decode<Segment>)
      return {manual,enabled,...contextualWords(topic,material,recent,manual,this.vocabulary(m.project).blocked)}
    }catch{
      // A missing material index must not interrupt transcription.
      return fallback
    }
  }
  asrTerms(id:string){
    const {manual,extra}=this.contextualTerms(id)
    return [...manual,...extra]
  }
  termSuggestions(id:string){
    const m=this.get(id)
    const policy=this.vocabulary(m.project)
    const parts=m.privateMode?[]:this.db.prepare('SELECT data FROM segments WHERE meeting_id=? ORDER BY start DESC LIMIT 600').all(id).reverse().map(decode<Segment>)
    const {enabled,packs,extra}=this.contextualTerms(id)
    return {enabled,packs,extra,auto:!!m.project&&policy.auto,items:candidates(parts,[...this.terms(m.project),...policy.blocked])}
  }
  learnTerms(id:string){
    const m=this.get(id)
    if(!m.project||m.privateMode||!this.vocabulary(m.project).auto)return 0
    const accepted=this.termSuggestions(id).items.filter(x=>x.builtin&&x.count>=3).slice(0,12)
    const fresh=entriesFor(accepted.map(x=>x.term),this.dictionary(),m.project,'自动学习')
    if(fresh.length)this.saveDictionary(fresh)
    return fresh.length
  }
  getSettings(): Settings {
    const row = this.db.prepare('SELECT data FROM settings WHERE id=1').get()
    if (!row) return defaults
    const {providerDefaults, ...data} = decode<Partial<Settings> & {providerDefaults?:number}>(row)
    const legacy = providerDefaults === undefined
    const oldUrl = 'https://api.openai.com/v1'
    const switchAsr = legacy && data.asr?.baseUrl===oldUrl && data.asr.model==='gpt-transcribe'
    const switchLlm = legacy && data.llm?.baseUrl===oldUrl && data.llm.model==='gpt-4.1-mini' && !data.chatModel?.trim()
    return {...defaults,...data,
      chatModel:switchLlm?defaults.chatModel:data.chatModel??defaults.chatModel,
      asr:switchAsr?defaults.asr:{...defaults.asr,...data.asr},
      llm:switchLlm?defaults.llm:{...defaults.llm,...data.llm},
    }
  }
  saveSettings(settings: Settings) {
    this.db.prepare('INSERT OR REPLACE INTO settings VALUES(1,?)').run(JSON.stringify({...settings,providerDefaults:1}))
  }
  private indexMeeting(meeting: Meeting) {
    this.unindex(meeting.id,'meeting',meeting.id)
    this.index(meeting.id,'meeting',meeting.id,tableColumns.map(key=>meeting[key]).join(' '))
  }
  private unindex(id: string, kind: string, itemId: string) {
    this.db.prepare('DELETE FROM search WHERE meeting_id=? AND kind=? AND item_id=?').run(id,kind,itemId)
  }
  private index(id: string, kind: string, itemId: string, text: string, ms: number | null = null, source: Source | null = null) {
    this.db.prepare('INSERT INTO search VALUES(?,?,?,?,?,?)').run(id,kind,itemId,text,ms,source)
  }
  search(query: string): SearchResult[] {
    const term = query.trim()
    if (!term) return []
    const base = "SELECT search.meeting_id AS id, content, timestamp, source, json_extract(meetings.data,'$.title') AS title FROM search JOIN meetings ON meetings.id=search.meeting_id WHERE "
    const long = [...term].length >= 3
    const filter = long ? 'search MATCH ?' : "instr(lower(content),lower(?))>0"
    const rows = this.db.prepare(base+filter+" ORDER BY CASE kind WHEN 'meeting' THEN 0 WHEN 'segment' THEN 1 ELSE 2 END, meetings.updated DESC LIMIT 60")
      .all(long ? '"'+term.replaceAll('"','""')+'"' : term)
    return rows.map(row => {
      const body = String(row.content)
      const from = Math.max(0,body.toLowerCase().indexOf(term.toLowerCase())-32)
      return {id:String(row.id),title:String(row.title),snippet:body.slice(from,from+135),timestamp:row.timestamp === null ? null : Number(row.timestamp),source:row.source as Source | undefined}
    })
  }
}
