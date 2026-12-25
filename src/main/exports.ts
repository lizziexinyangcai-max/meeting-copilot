import { plainNotes } from '../shared/transcript.ts'
import { minutesText } from '../shared/minutes-view.ts'
import { writeFile } from 'node:fs/promises'
import { Document, HeadingLevel, Packer, PageOrientation, Paragraph, TextRun } from 'docx'
import type { CitationMap, GeneratedDocument, MeetingDetail, WordLayout, WordTextStyle } from '../shared/types.ts'
import { speakerLabels } from '../shared/speakers.ts'

const time = (ms: number) => {
  const seconds = Math.floor(ms/1000)
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':')
}
const cleanCitations = (text: string, evidence: CitationMap) => text.replace(/\[\[seg:([a-z\d-]+)\]\]/gi,
  (_,id)=>evidence[id] ? `[${time(evidence[id].startMs)}]` : '〔来源待核实〕')

export function meetingMarkdown(detail: MeetingDetail, documentId?: string) {
  const {meeting:m,notes,segments,documents,insights} = detail
  const doc = documents.find(item=>item.id===documentId) ?? documents[0]
  const lines = [
    '# '+m.title,'',
    ...[['公司',m.company],['访谈对象',m.interviewee],['参会人员',m.participants],['会议时间',m.startedAt],
      ['会议地点',m.location],['会议类型',m.type],['关联项目',m.project],['会议时长',time(m.durationMs)]]
      .filter(([,value])=>value).map(([name,value])=>`- ${name}：${value}`),'',
  ]
  if(m.background) lines.push('## 会议背景','',m.background,'')
  if(doc) lines.push('## 会议纪要','',cleanCitations(doc.content,doc.evidence),'')
  if(notes) lines.push('## 人工笔记','',plainNotes(notes),'')
  if(insights.topics.length) lines.push('## 核心摘要','',...insights.topics.map(item=>'- ['+time(item.evidence[0].startMs)+'] **'+item.title+'** '+item.text),'')
  if(insights.questions.length) {
    const status={open:'待追问',answered:'已回答',withdrawn:'已撤下'}
    lines.push('## 尽调问题','',...insights.questions.map(item=>'- ['+status[item.status]+'] '+item.question+(item.reason?' — '+item.reason:'')),'')
  }
  if(segments.length) {
    const labels = {mic:'麦克风',system:'系统音频',import:'导入'}
    const speakers=speakerLabels(segments)
    lines.push('## 逐字稿','',...segments.map(segment=>`[${time(segment.startMs)}] ${labels[segment.source]}${speakers.has(segment.id)?' · '+speakers.get(segment.id):''}  ${segment.corrected ?? segment.raw}`),'')
  }
  return lines.join('\n')
}

const headings = [HeadingLevel.HEADING_1,HeadingLevel.HEADING_2,HeadingLevel.HEADING_3,HeadingLevel.HEADING_4,HeadingLevel.HEADING_5,HeadingLevel.HEADING_6]
function docParagraph(line: string, layout?:WordLayout, title=false) {
  const heading = /^(#{1,6})\s+(.+)$/.exec(line)
  const level=heading?heading[1].length-1:undefined
  const format:WordTextStyle={...layout?.body,...(title?layout?.title:level===undefined?{}:layout?.headings?.[level])}
  const bullet = /^\s*[-*]\s+(.+)$/.exec(line)
  const text = heading?.[2]??bullet?.[1]??line
  const {font,eastAsia,size,bold,color,alignment,before,after,line:lineSpacing}=format
  const children = text.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map(part=>{
    const strong=part.startsWith('**')
    return new TextRun({text:strong?part.slice(2,-2):part,font:font||eastAsia?{ascii:font,hAnsi:font,eastAsia:eastAsia??font,cs:font}:undefined,
      size,bold:strong||bold,color})
  })
  return new Paragraph({children,heading:title?HeadingLevel.TITLE:level===undefined?undefined:headings[level],alignment,
    ...(before!==undefined||after!==undefined||lineSpacing!==undefined?{spacing:{before,after,line:lineSpacing}}:{}),bullet:bullet?{level:0}:undefined})
}

function wordDocument(children:Paragraph[],layout?:WordLayout){
  const page=layout?.page
  // docx applies the orientation swap when serializing.
  const width=page?.landscape?page.height:page?.width
  const height=page?.landscape?page.width:page?.height
  return new Document({sections:[{children,properties:page?{page:{size:{width,height,
    orientation:page.landscape?PageOrientation.LANDSCAPE:PageOrientation.PORTRAIT},
    margin:{top:page.top,right:page.right,bottom:page.bottom,left:page.left}}}:undefined}],
    styles:{default:{document:{run:{font:'PingFang SC',size:22}}}}})
}

function formattedMinutes(title:string,doc:GeneratedDocument,layout:WordLayout){
  const lines=minutesText(doc.content).split(/\r?\n/).map(s=>s.trim()).filter(Boolean)
  const clean=(s:string)=>s.replace(/^#{1,6}\s+/,'').replace(/\*\*/g,'').trim()
  const hasTitle=/^#\s/.test(lines[0]??'')||clean(lines[0]??'')===title
  const caption=hasTitle?clean(lines.shift()!):title
  const paragraph=(text:string,style?:WordTextStyle)=>docParagraph(text,{name:layout.name,body:style})
  return wordDocument([paragraph(caption,layout.title),...lines.map(line=>{
    const text=clean(line).replace(/^[QA]\s*[:：]\s*/i,'')
      .replace(/([一-鿿]) +(?=[a-zA-Z0-9])|([a-zA-Z0-9]) +(?=[一-鿿])/g,'$1$2')
      .replace(/ +([。，；！？])/g,'$1')
    const question=/^#|^\*\*.+\*\*$/.test(line)||/[？?]$/.test(text)||/^请介绍/.test(text)
    return paragraph(text,question?layout.directHeading:layout.body)
  })],layout)
}

export async function writeMinutesWord(path:string,title:string,doc:GeneratedDocument){
  if(doc.wordLayout?.directHeading)return writeFile(path,await Packer.toBuffer(formattedMinutes(title,doc,doc.wordLayout)))
  const paragraphs=[docParagraph(title,doc.wordLayout,true),
    ...cleanCitations(doc.content,doc.evidence).split(/\r?\n/).map(line=>docParagraph(line,doc.wordLayout))]
  return writeFile(path,await Packer.toBuffer(wordDocument(paragraphs,doc.wordLayout)))
}

export async function exportText(path: string, format: 'md' | 'docx' | 'txt' | 'json', detail: MeetingDetail, documentId?: string) {
  if (format==='json') return writeFile(path,JSON.stringify(detail,null,2),'utf8')
  const markdown = meetingMarkdown(detail,documentId)
  if (format==='docx') {
    const layout=(detail.documents.find(item=>item.id===documentId)??detail.documents[0])?.wordLayout
    const document = wordDocument(markdown.split('\n').map((line,index)=>docParagraph(line,layout,!!layout&&index===0)),layout)
    return writeFile(path,await Packer.toBuffer(document))
  }
  const exported = format==='txt' ? markdown.replace(/^#{1,6}\s+/gm,'').replace(/\*\*([^*]+)\*\*/g,'$1') : markdown
  return writeFile(path,exported,'utf8')
}
