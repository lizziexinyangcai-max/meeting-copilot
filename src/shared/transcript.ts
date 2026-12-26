import type { Segment } from './types.ts'

export const summaryWindowMs = 120_000
export const transcriptText = (segment:Segment) => segment.corrected ?? segment.raw

export function needsChineseTranslation(value:string) {
  if (!/[a-z]{2}/i.test(value)) return false
  return !/\p{Script=Han}/u.test(value) || /\b[a-z]{2,}(?:[ ,]+[a-z]{2,}){2}/i.test(value)
}

// Apply the same display rules to saved summaries without rewriting meeting history.
export function summaryText(raw:string,speaker:string){
  let body=raw.trim()
    .replace(/^(?:根据(?:以上|上述|本段|当前|提供的)?(?:逐字稿|对话|会议记录)(?:内容)?(?:显示|可知|来看)?[，,：:]\s*|(?:摘要|总结|核心观点)[：:]\s*)/,'')
    .replace(/^(?:作为(?:一个|一名)?(?:AI(?:助手|语言模型)?|人工智能(?:助手)?|语言模型|大语言模型)[，,]我(?:无法|不能)|(?:抱歉|很抱歉)[，,]?我(?:无法|不能)(?:根据|从|提供|回答))[^。！？]*(?:[。！？]|$)\s*/i,'')
  const label=body.match(/^发言人\s*\d+/)?.[0]
  if(label&&label.replace(/\s/g,'')===speaker.replace(/\s/g,'')){
    body=body.slice(label.length).trimStart().replace(/^(?:表示|指出|提到|介绍|强调|称|说(?!明|服))?[，,：:]?\s*/,'')
  }else if(speaker&&body.startsWith(speaker)&&/^(?:表示|指出|提到|介绍|强调|称|说)?[，,：:]/.test(body.slice(speaker.length))){
    body=body.slice(speaker.length).replace(/^(?:表示|指出|提到|介绍|强调|称|说)?[，,：:]\s*/,'')
  }
  return body.replace(/(^|[。！？]\s*)(?:以上(?:内容|信息)?仅供参考|具体情况请以[^。]*为准|建议(?:您)?咨询专业人士)[。！]?$/,'$1').trim()
}

// Notes store references only. Image bytes stay in the meeting's material store.
const noteImagePattern=/!\[笔记图片\]\(mc-note:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\?width=(100|[2-9]\d))?\)/g
export const noteImage=(id:string,width?:number)=>'![笔记图片](mc-note:'+id+
  (width!==undefined&&Number.isFinite(width)?'?width='+Math.max(20,Math.min(100,Math.round(width))):'')+')'
export const plainNotes=(value:string)=>value.replace(noteImagePattern,'\n[本地图片]\n')
export function noteSections(value:string){
  const sections:{start:number;text:string;image?:string;width?:number}[]=[]
  let start=0
  for(const match of value.matchAll(noteImagePattern)){
    sections.push({start,text:value.slice(start,match.index),image:match[1],width:match[2]?Number(match[2]):undefined})
    start=match.index+match[0].length
  }
  sections.push({start,text:value.slice(start)})
  return sections
}
