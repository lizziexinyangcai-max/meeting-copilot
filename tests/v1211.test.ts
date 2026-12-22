import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { Store } from '../src/main/database.ts'
import { writeMinutesWord } from '../src/main/exports.ts'
import { readWordLayout } from '../src/main/word-template.ts'
import { VoiceMatcher } from '../src/main/speaker-match.ts'
import { speakerLabels, statementSpeaker } from '../src/shared/speakers.ts'
import { visibleQuestions } from '../src/shared/diligence.ts'
import { InsightSessions, mergeInsights } from '../src/main/insights.ts'
import { AgentPolicies, ContextEngine, MeetingStateManager, MeetingTools } from '../src/main/agent.ts'
import { parseDocument } from '../src/main/document-parser.ts'
import { Knowledge } from '../src/main/knowledge.ts'
import type { MeetingFields, Segment } from '../src/shared/types.ts'

const fields:MeetingFields={title:'虚构会议',company:'',industry:'',type:'其他',startedAt:'',location:'',interviewee:'',
  participants:'',tags:'',background:'',project:'',templateId:'pitch',privateMode:false}
const word=(value:string)=>strToU8(value.replace('<w:root>','<w:root xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'))

test('上传 Word 版式并导出纪要，保留正文字号、中文字体、标题和页面设置',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'meeting-word-'))
  const store=new Store(':memory:')
  t.after(async()=>{store.db.close();await rm(dir,{recursive:true,force:true})})
  const archive=zipSync({
    'word/styles.xml':word('<w:root><w:style w:type="paragraph" w:styleId="Normal" w:default="1"><w:rPr><w:rFonts w:ascii="Arial" w:eastAsia="宋体"/><w:sz w:val="22"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:basedOn w:val="Normal"/><w:rPr><w:sz w:val="32"/><w:b/></w:rPr></w:style></w:root>'),
    'word/document.xml':word('<w:root><w:body><w:p><w:r><w:t>示例模板原文字，不应进入导出。</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:left="1300" w:right="1100"/></w:sectPr></w:body></w:root>'),
  })
  const layout=readWordLayout(archive,'访谈.docx')
  assert.equal(layout.body?.eastAsia,'宋体')
  assert.equal(layout.headings?.[0].size,32)
  const meeting=store.create(fields).meeting.id
  const doc=store.addDocument(meeting,{templateId:'custom',mode:'detailed',model:'验收',
    content:'# 技术议题\n纪要正文 [[seg:part]]',citations:['part'],
    evidence:{part:{raw:'证据',corrected:null,source:'mic',startMs:2000}},wordLayout:layout})
  store.editDocument(meeting,doc.id,doc.content,doc.citations,doc.evidence)
  const revised=store.detail(meeting).documents[0]
  assert.deepEqual(revised.wordLayout,layout)
  const path=join(dir,'minutes.docx')
  await writeMinutesWord(path,'虚构会议',revised)
  const output=new TextDecoder().decode(unzipSync(await readFile(path))['word/document.xml'])
  for(const value of ['w:eastAsia="宋体"','w:val="22"','w:val="32"','w:orient="landscape"','w:w="16838"','w:left="1300"','[00:00:02]','纪要正文']){
    assert.ok(output.includes(value),value)
  }
  assert.ok(!output.includes('示例模板原文字'))
})

const turn=(id:string,groupStartMs=0,speakerId='1'):Segment=>({
  id,source:'import',startMs:groupStartMs,endMs:groupStartMs+2000,raw:'测试',corrected:null,starred:false,confidence:null,
  speaker:{id:speakerId,groupStartMs},
})
const a={speechMs:2300,vector:[1,0]},b={speechMs:2300,vector:[0,1]}

test('同一云端编号能分开不同音色，断线换号、缺少标签也能匹配同一人',()=>{
  const matcher=new VoiceMatcher()
  const first=matcher.identify(turn('1'),a)
  const second=matcher.identify(turn('2'),b)
  assert.equal(first,'local:1')
  assert.equal(second,'local:2')
  assert.equal(matcher.identify(turn('3',30000,'7'),a),first)
  assert.equal(matcher.identify({...turn('4'),speaker:undefined},b),second)
  assert.equal(matcher.identify({...turn('5'),source:'mic'},a),'local:3')
})
test('短句和模糊音色不新建编号，长句建立档案后可补认，手动命名保留',()=>{
  const matcher=new VoiceMatcher()
  const part=turn('first')
  const short={...a,speechMs:520}
  assert.equal(matcher.identify(part,null),undefined)
  assert.equal(matcher.identify(part,short),undefined)
  const voice=matcher.identify(turn('later'),a)
  assert.equal(matcher.identify(part,short,'review'),voice)
  assert.equal(matcher.identify(turn('other'),b),'local:2')
  assert.equal(matcher.identify(turn('mixed'),{speechMs:2100,vector:[Math.SQRT1_2,Math.SQRT1_2]}),undefined)
  const speaker={id:'1',groupStartMs:0,voice,local:'matched' as const}
  const labels=speakerLabels([{...part,speaker,speakerName:'技术负责人'},{...turn('later'),speaker}])
  assert.equal(labels.get('later'),'技术负责人')
  const evidence=[{segmentId:'first',source:'import' as const,startMs:0}]
  assert.equal(statementSpeaker(evidence,labels,'发言人 9'),'技术负责人')
  assert.equal(statementSpeaker([...evidence,{...evidence[0],segmentId:'missing'}],labels,'发言人 9'),'发言人待确认')
})
test('乱序到达和重新打开会议保留本机编号，待确认发言不占号',()=>{
  const matcher=new VoiceMatcher()
  const saved:Segment={...turn('known'),speaker:{id:'2',groupStartMs:0,local:'matched',voice:'local:2'}}
  const pending:Segment={...turn('pending'),speaker:{id:'1',groupStartMs:0,local:'pending'}}
  matcher.reserve([saved])
  assert.equal(matcher.identify(saved,a),'local:2')
  assert.equal(matcher.identify(turn('new'),b),'local:3')
  assert.deepEqual([...speakerLabels([pending,saved]).values()],['发言人 2'])
})
test('无原始发言人也能写入音色，保留并发修改并忽略过期结果',t=>{
  const store=new Store(':memory:')
  t.after(()=>store.db.close())
  const id=store.create(fields).meeting.id
  const part={...turn('one'),speaker:undefined}
  store.appendLiveSegment(id,'test',part)
  store.editSegment(id,part.id,'校正',true,'投资人')
  assert.equal(store.saveVoices(id,[{part,voice:'local:1'}]),1)
  assert.equal(store.saveVoices(id,[{part:{...part,startMs:5},voice:'local:2'}]),0)
  const [row]=store.segments(id)
  assert.equal(row.speaker?.voice,'local:1')
  assert.equal(row.speakerName,'投资人')
  assert.equal(row.corrected,'校正')
  assert.equal(row.starred,true)
})

test('材料证据可支撑尽调追问，无效引用和重复待核实问题不显示',()=>{
  const old={topics:[],questions:[],updatedAt:null}
  const file={id:'42',materialId:'ppt',name:'合成 BP.pptx',location:'幻灯片 1',text:'团队曾维护两代自产系统',version:1,modified:0}
  const accepted={question:'哪位团队成员曾负责两代系统架构',reason:'需了解团队技术积累',status:'open',materialRefs:[42]}
  const {questions}=mergeInsights(old,{questions:[accepted,{...accepted,question:'另一个问题',materialRefs:['99']}]},[],[file])
  assert.equal(questions.length,1)
  assert.equal(questions[0].materials?.[0].id,'42')
  assert.equal(visibleQuestions({...old,questions},['- 待核实：哪位团队成员曾负责两代系统架构？']).length,0)
  assert.equal(visibleQuestions({...old,questions},['- 本轮融资尚未确认。']).length,1)
})

test('Notes 的 PPT 在尚无逐字稿时启动分析，范围变更后旧授权失效',async t=>{
  const store=new Store(':memory:')
  const meeting=store.create(fields).meeting.id
  const knowledge=new Knowledge(store,()=>false,parseDocument)
  const context=new ContextEngine(new MeetingStateManager(store),new MeetingTools(knowledge))
  const agent=new InsightSessions(store,()=>{},1)
  t.after(()=>{agent.disableAll();knowledge.close();store.db.close()})
  const slide=(value:string)=>zipSync({'ppt/slides/slide1.xml':strToU8('<a:slide xmlns:a="urn:slide"><a:p><a:t>'+value+'</a:t></a:p></a:slide>')})
  const first=await knowledge.import(meeting,'架构.pptx',Buffer.from(slide('创始团队负责两代推理系统')),'Notes')
  const token=knowledge.consentScope(meeting).token
  const policies=new AgentPolicies(store)
  let requests=0
  agent.enable(meeting,{async complete(messages){
    const body=JSON.parse(messages[1].content)
    requests++
    assert.deepEqual(body.transcript,[])
    assert.equal(body.context.materials[0].materialId,first.id)
    assert.equal(body.newNotes[0],body.context.materials[0].id)
    return JSON.stringify({topics:[],questions:[{question:'团队两代系统的分工如何演变',status:'open',materialRefs:body.newNotes}]})
  }},{policy:()=>policies.read('meeting',meeting).effective,context,permitMaterial:()=>knowledge.consentScope(meeting).token===token})
  for(let tries=0;tries<100&&!store.insights(meeting).questions.length;tries++)await delay(15)
  assert.equal(store.insights(meeting).questions[0]?.materials?.[0].location,'幻灯片 1')
  await knowledge.import(meeting,'芯片.pptx',Buffer.from(slide('替换了受授权的测试材料')),'Notes')
  agent.retry(meeting)
  await delay(800)
  assert.equal(requests,1)
})

test('directly formatted Word paragraphs distinguish title, question and answer',async()=>{
  const p=(size:number,bold:boolean,center=false)=>`<w:p><w:pPr>${center?'<w:jc w:val="center"/>':''}</w:pPr><w:r><w:rPr><w:b w:val="${+bold}"/><w:sz w:val="${size}"/></w:rPr><w:t>sample</w:t></w:r></w:p>`
  const layout=readWordLayout(zipSync({'word/document.xml':strToU8(`<w:document xmlns:w="urn:test"><w:body>${p(30,true,true)+p(22,true)+p(21,false)}</w:body></w:document>`)}),'test.docx')
  assert.equal(layout.body?.bold,false)
  const folder=await mkdtemp(join(tmpdir(),'minutes-'))
  try{
    const path=join(folder,'minutes.docx')
    await writeMinutesWord(path,'重复标题',{content:'# 标题\n\n## Q：问题？\nA：回答。[[seg:abc]]',wordLayout:layout,evidence:{}} as Parameters<typeof writeMinutesWord>[2])
    const xml=new TextDecoder().decode(unzipSync(await readFile(path))['word/document.xml'])
    assert.doesNotMatch(xml,/重复标题|seg:|来源待核实|Q：|A：/)
    assert.deepEqual([...xml.matchAll(/<w:sz w:val="(\d+)"/g)].map(m=>m[1]),['30','22','21'])
  }finally{await rm(folder,{recursive:true,force:true})}
})
