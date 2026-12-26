export type Source = 'mic' | 'system' | 'import'
export type Mode = 'mic' | 'system' | 'both'
export type MeetingStatus = 'new' | 'recording' | 'paused' | 'processing' | 'review' | 'done' | 'failed'

export interface AgendaItem {text:string;done:boolean}
export interface MeetingFields {
  agenda?:AgendaItem[]
  title: string
  company: string
  industry: string
  type: string
  startedAt: string
  location: string
  interviewee: string
  participants: string
  tags: string
  background: string
  goal?: string
  project: string
  templateId: string
  privateMode: boolean
}
export interface Meeting extends MeetingFields {
  id: string
  durationMs: number
  status: MeetingStatus
  starred: boolean
  archived: boolean
  updatedAt: string
}
export interface Segment {
  id: string
  source: Source
  startMs: number
  endMs: number
  raw: string
  corrected: string | null
  confidence: number | null
  starred: boolean
  speaker?: { id: string; groupStartMs: number; voice?:string; local?:'pending'|'matched'|'uncertain' }
  speakerName?: string
  translation?: { original: string; text: string }
}
export interface InsightEvidence { segmentId:string; startMs:number; source:Source }
export interface InsightTopic { id:string; title:string; text:string; evidence:InsightEvidence[] }
export interface InsightQuestion {
  id:string; question:string; reason:string
  status:'open'|'answered'|'withdrawn'
  evidence:InsightEvidence[]
  materials?:MaterialHit[]
  feedback?:'answered'|'dismissed'
}
export interface SummaryVersion {
  startMs:number; endMs:number; updatedAt:string
  statements:{speaker:string; text:string; evidence:InsightEvidence[]}[]
}
export interface LiveInsights { topics:InsightTopic[]; questions:InsightQuestion[]; updatedAt:string|null; versions?:SummaryVersion[]; findings?:AgentFinding[]; usedMaterials?:MaterialHit[] }
export interface InsightRuntime {
  enabled:boolean; phase:'waiting'|'streaming'|'error'
  message?:string; preview?:LiveInsights
}
export type TranslationRuntime = Pick<InsightRuntime,'enabled'|'phase'|'message'>
export interface WordTextStyle {
  font?:string; eastAsia?:string; size?:number; bold?:boolean; color?:string;
  alignment?:'left'|'center'|'right'|'both'; before?:number; after?:number; line?:number
}
export interface WordLayout {
  directHeading?:WordTextStyle
  name:string; title?:WordTextStyle; body?:WordTextStyle; headings?:WordTextStyle[]
  page?:{width?:number;height?:number;landscape?:boolean;top?:number;bottom?:number;left?:number;right?:number}
}
export interface Template { id: string; name: string; prompt: string; builtin: boolean; wordLayout?:WordLayout }
export interface DictionaryEntry { id: string; term: string; aliases: string; category: string; project: string; replacement: string }
export type DocMode = 'detailed' | 'summary' | 'qa' | 'topics' | 'custom'
export type CitationMap = Record<string, Pick<Segment, 'startMs' | 'source' | 'raw' | 'corrected'>>
export interface GeneratedDocument {
  id: string
  version: number
  templateId: string
  mode: DocMode
  content: string
  model: string
  createdAt: string
  citations: string[]
  evidence: CitationMap
  wordLayout?:WordLayout
}
export interface ChatMessage {
  general?:boolean
  id: string
  role: 'user' | 'assistant'
  content: string
  citations: string[]
  evidence: CitationMap
}
export type RecordingChoice={token:string;name:string;bytes:number}
export type RecordingPart={name:string;startMs:number;durationMs:number;state:'已转写'|'待转写'|'已部分转写'|'待重试'|'导入未完成'}
export interface MeetingDetail {
  recordings?:RecordingPart[]
  meeting: Meeting
  notes: string
  noteLayout?:string
  segments: Segment[]
  insights: LiveInsights
  documents: GeneratedDocument[]
  chats: ChatMessage[]
  sources: Source[]
  warning: string
  materialCount?:number
}
export interface Endpoint { baseUrl: string; model: string; hasKey: boolean }
export interface Settings { contextHotwords?:boolean; savedProviders?:string[]; remembered?:import('./provider-catalog.ts').Remembered; hasAsrFileKey?:boolean; asr: Endpoint; llm: Endpoint; chatModel: string; liveTranscribe: boolean; theme: 'system' | 'light' | 'dark'; credentialAccess?: 'file-unavailable'|'keychain-unavailable'; taskDestinations?:Partial<Record<ModelTask,ModelDestination>> }
export type SettingsUpdate = Omit<Settings, 'asr' | 'llm' | 'credentialAccess' | 'hasAsrFileKey'> & { asr: Omit<Endpoint, 'hasKey'>; llm: Omit<Endpoint, 'hasKey'>; asrKey?: string; asrFileKey?: string; llmKey?: string }
export interface CaptureState { meetingId: string; mode: Mode; phase: 'starting' | 'recording' | 'paused'; offsetFrame: number; streaming: boolean }
export interface ChunkInput { startFrame: number; tracks: Partial<Record<Source, ArrayBuffer>> }
export interface SearchResult { id: string; title: string; snippet: string; timestamp: number | null; source?: Source }
export type AppEvent = { meetingId?: string; kind: 'changed' | 'insights' | 'translation' | 'activity' | 'capture'; message?: string; operation?: string; delta?: string; frames?: number; levels?: Partial<Record<Source,number>>; stopped?: boolean; insights?:InsightRuntime; translation?:TranslationRuntime }

export interface Commands extends DesktopMaterialCommands, AgentPolicyCommands, ModelCommands, FeishuCommands, DesktopDocumentCommands {
  'meeting:list': { a: []; r: Meeting[] }
  'meeting:create': { a: [MeetingFields]; r: MeetingDetail }
  'meeting:open': { a: [string]; r: MeetingDetail }
  'meeting:update': { a: [string, Partial<MeetingFields & Pick<Meeting, 'starred' | 'archived' | 'status'>>]; r: Meeting }
  'meeting:delete': { a: [string]; r: void }
  'meeting:search': { a: [string]; r: SearchResult[] }
  'ai:note': {a:[string,string,boolean,ModelDestination,'polish'|'outline'|'explain'];r:string}
  'note:save': { a: [string, string,string?]; r: void }
  'segment:edit': { a: [string, string, string | null, boolean, string?]; r: void }
  'insights:status': { a: [string]; r: InsightRuntime }
  'insights:enable': { a: [string, boolean, ModelDestination?, string?]; r: InsightRuntime }
  'insights:disable': { a: [string]; r: InsightRuntime }
  'insights:retry': { a: [string]; r: InsightRuntime }
  'translation:status': { a: [string]; r: TranslationRuntime }
  'translation:enable': { a: [string, boolean, ModelDestination?]; r: TranslationRuntime }
  'translation:disable': { a: [string]; r: TranslationRuntime }
  'translation:retry': { a: [string]; r: TranslationRuntime }
  'capture:prepare': { a: [string, Mode, boolean, string, boolean?, ModelDestination?]; r: CaptureState }
  'capture:devices': { a: []; r: {id:string;name:string}[] }
  'capture:ready': { a: [string]; r: void }
  'capture:write': { a: [string, ChunkInput]; r: void }
  'capture:stream': { a: [string, number, ArrayBuffer, Source?]; r: void }
  'capture:phase': { a: [string, 'recording' | 'paused']; r: void }
  'capture:stop': { a: [string, string?]; r: void }
  'capture:import': { a: [string]; r: boolean|'duplicate' }
  'asr:retry': { a: [string, boolean, boolean, { destination:ModelDestination; importedOnly?:boolean; file?:boolean }?]; r: void }
  'settings:get': { a: []; r: Settings }
  'settings:save': { a: [SettingsUpdate]; r: Settings }
  'settings:public-board': {a:[import('./aw-index.ts').IndexMode];r:import('./aw-index.ts').PublicIndex}
  'settings:board': {a:[];r:import('./aa-index.ts').Reading|null}
  'settings:probe': {a:[import('./provider-catalog.ts').Probe];r:void}
  'settings:test': { a: ['asr' | 'llm' | 'asr-file']; r: void }
  'template:list': { a: []; r: Template[] }
  'template:save': { a: [Template]; r: void }
  'template:delete': { a: [string]; r: void }
  'dictionary:candidates': {a:[string];r:{enabled:boolean;packs:string[];extra:string[];auto:boolean;items:ReturnType<typeof import('./hotwords.ts').candidates>}}
  'dictionary:auto': {a:[string,string,boolean];r:void}
  'dictionary:list': { a: []; r: DictionaryEntry[] }
  'dictionary:save': { a: [DictionaryEntry[]]; r: void }
  'dictionary:delete': { a: [string]; r: void }
  'ai:generate': { a: [string, string, DocMode, string, boolean]; r: GeneratedDocument|undefined }
  'ai:general': {a:[string,string,boolean,ModelDestination];r:void}
  'ai:expand': {a:[string,string,boolean,ModelDestination];r:string[]}
  'ai:ask': { a: [string, string, boolean]; r: void }
  'document:save': { a: [string, string, string]; r: void }
  'export:meeting': { a: [string, 'md' | 'docx' | 'txt' | 'json' | 'wav', string?]; r: boolean }
  'backup:create': { a: []; r: boolean }
  'backup:restore': { a: []; r: boolean }
  'app:privacy': { a: ['mic' | 'system']; r: void }
}
export interface DesktopDocumentCommands {
  'capture:pick':{a:[];r:RecordingChoice[]}
  'capture:forget':{a:[string[]];r:void}
  'capture:append':{a:[string|null,string];r:{id:string;duplicate:boolean}}
  'agenda:read': {a:[string,ArrayBuffer];r:string}
  'materials:retry': {a:[string,string];r:Material}
  'app:update-now':{a:[string];r:string}
  'app:update-pref':{a:[boolean?];r:boolean}
  'app:update-progress':{a:[];r:{percent:number;message:string;canPause:boolean}}
  'app:update-pause':{a:[];r:void}
  'app:updates':{a:[];r:{current:string;latest:string;available:boolean;asset:string}}
  'app:release':{a:[string?];r:void}
  'app:aa-view': {a:[boolean];r:boolean}
  'app:aa-origin': {a:[];r:void}
  'app:portal': {a:[string,import('./provider-catalog.ts').Portal];r:void}
  'app:check': {a:[];r:import('./readiness.ts').DeviceCheck}
  'speakers:rebuild': {a:[string];r:number}
  'template:pick-word': {a:[];r:WordLayout|null}
  'template:pick-instructions': {a:[];r:string|null}
  'document:word': {a:[string,string];r:boolean}
}
export interface DesktopApi {
  readonly platform?:string
  droppedRecordings?:(files:File[])=>Promise<RecordingChoice[]>
  invoke<K extends keyof Commands>(command: K, ...args: Commands[K]['a']): Promise<Commands[K]['r']>
  subscribe(listener: (event: AppEvent) => void): () => void
}

export interface MaterialPart {location:string; text:string}
export interface LocalFolder {id:string; path:string; exclusions:string[]; scannedAt:string|null; error:string|null}
export interface Material {
  id:string; folderId:string|null; meetingId:string|null; path:string; name:string; type:string; size:number; modified:number;
  hash:string; version:number; importedAt:string; error:string|null; notes:string; included:boolean
}
export interface MaterialScope {mode:'meeting'|'library'|'mixed'; folderIds:string[]; locked:boolean}
export interface MaterialHit extends MaterialPart {
  id:string; materialId:string; name:string; version:number; modified:number
}
export interface MaterialBrief {
  createdAt:string; model:string; items:{kind:'fact'|'inference'|'question'; text:string; refs:string[]}[]; evidence:MaterialHit[]
}

export interface DesktopMaterialCommands {
  'knowledge:status': {a:[]; r:{enabled:boolean; automatic:boolean; folders:LocalFolder[]; scanning:boolean}}
  'knowledge:settings': {a:[boolean,boolean]; r:void}
  'knowledge:add': {a:[]; r:void}
  'knowledge:remove': {a:[string]; r:void}
  'knowledge:exclude': {a:[string,string[]]; r:void}
  'knowledge:scan': {a:[]; r:void}
  'knowledge:list': {a:[string?]; r:Material[]}
  'materials:list': {a:[string]; r:Material[]}
  'materials:pick': {a:[string]; r:Material[]}
  'materials:import': {a:[string,string,ArrayBuffer,boolean?]; r:Material}
  'materials:reuse': {a:[string,string]; r:Material}
  'materials:update': {a:[string,string,string,boolean]; r:void}
  'materials:remove': {a:[string,string]; r:void}
  'materials:open': {a:[string,string?]; r:{material:Material; parts:MaterialPart[]; image?:string; vision?:ScreenshotAnalysis}}
  'materials:scope': {a:[string,MaterialScope?]; r:MaterialScope}
  'materials:consent': {a:[string]; r:{token:string;labels:string[]}}
  'materials:search': {a:[string,string?]; r:MaterialHit[]}
  'materials:brief': {a:[string]; r:MaterialBrief|null}
  'materials:generate': {a:[string,MaterialHit[],boolean,{baseUrl:string;model:string}]; r:MaterialBrief}
  'screenshots:sources': {a:[];r:{id:string;name:string}[]}
  'screenshots:take': {a:[string,string];r:Material}
  'screenshots:analyse': {a:[string,string,ModelDestination,boolean];r:ScreenshotAnalysis}
}
export interface ScreenshotAnalysis { text:string;model:string;createdAt:string }

export const agentFeatures=['summary','questions','metrics','contradictions','topics','screenshot'] as const
export type AgentFeature=typeof agentFeatures[number]
export interface AgentPolicy {
  summary:boolean; questions:boolean; metrics:boolean; contradictions:boolean; topics:boolean; screenshot:boolean
  cadence:'smart'|'high'|'low'|'manual'
}
export type AgentScope = 'global'|'project'|'meeting'
export type ModelDestination = {baseUrl:string;model:string}
export interface AgentFinding {
  id:string; kind:'metric'|'contradiction'|'gap'|'topic'; text:string; evidence:InsightEvidence[]; materials:MaterialHit[]
}
export interface AgentPolicyCommands {
  'agent:settings': {a:[AgentScope,string]; r:{effective:AgentPolicy; own:Partial<AgentPolicy>}}
  'agent:save': {a:[AgentScope,string,Partial<AgentPolicy>]; r:AgentPolicy}
  'agent:projects': {a:[string]; r:{project:string;company:string;reason:string}[]}
  'agent:analyse': {a:[string,ModelDestination,boolean]; r:InsightRuntime}
  'agent:feedback': {a:[string,string,'answered'|'dismissed']; r:void}
}

export const modelTasks=['analysis','brief','translation','documents','chat','vision'] as const
export type ModelTask=typeof modelTasks[number]
export interface ModelProfile extends ModelDestination {
  id:string; name:string; provider:string; contextWindow:number; maxOutput:number; timeoutMs:number
  json:boolean; vision:boolean; tools:boolean; meetingRequestLimit:number
}
export interface ModelCommands {
  'models:get':{a:[]; r:{profiles:ModelProfile[];routes:Partial<Record<ModelTask,string>>}}
  'models:save':{a:[ModelProfile,string?];r:ModelProfile}
  'models:route':{a:[ModelTask,string];r:void}
  'models:test':{a:[string];r:void}
}

export interface FeishuSettings { appId:string; folder:string; enabled:boolean }
export interface FeishuReceipt { documentId:string; status:'creating'|'partial'|'complete'; }
export interface FeishuCommands {
  'feishu:get': {a:[];r:FeishuSettings}
  'feishu:save': {a:[FeishuSettings,string?];r:void}
  'feishu:test': {a:[];r:void}
  'feishu:status': {a:[string,string];r:FeishuReceipt|null}
  'feishu:verify': {a:[string,string];r:FeishuReceipt}
  'feishu:publish': {a:[string,string,string,string,boolean];r:FeishuReceipt}
}
