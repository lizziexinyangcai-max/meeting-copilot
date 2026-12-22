import { windowsText } from './windows-media.ts'
import { spawn } from 'node:child_process'
import { workerData, parentPort } from 'node:worker_threads'
import { unzipSync } from 'fflate'
import { SaxesParser } from 'saxes'
import { join } from 'node:path'
import type { MaterialPart } from '../shared/types.ts'
import { readWordLayout } from './word-template.ts'

const decode=(value:Uint8Array)=>new TextDecoder('utf-8',{fatal:true}).decode(value)

function xml(input:Uint8Array, start:(name:string,attrs:Record<string,string>)=>void, chars:(text:string)=>void, end:(name:string)=>void) {
  const parser=new SaxesParser()
  parser.on('doctype',()=>{throw Error('此文件包含不受支持的 XML 声明。')})
  parser.on('opentag',tag=>start(tag.name,tag.attributes))
  parser.on('text',chars)
  parser.on('cdata',chars)
  parser.on('closetag',tag=>end(tag.name))
  parser.write(decode(input)).close()
}

function office(type:string,data:Uint8Array):MaterialPart[] {
  let expanded=0, count=0
  const archive=unzipSync(data,{filter:file=>{
    if(!/^(word\/document|ppt\/slides\/slide\d+|xl\/(workbook|sharedStrings|worksheets\/sheet\d+))\.xml$/.test(file.name))return false
    expanded+=file.originalSize
    if(++count>500||expanded>35*1024*1024)throw Error('文档展开后的大小超出索引限制。')
    return true
  }})
  const readText=(bytes:Uint8Array,tag:string,separator:string,line?:string)=>{
    let output='', active=false
    xml(bytes,name=>{if(name===tag)active=true},input=>{if(active)output+=input},name=>{
      if(name===tag){active=false;output+=separator}
      if(name===line)output+='\n'
    })
    return output
  }
  if(type==='docx'){
    if(!archive['word/document.xml'])throw Error('Word 文档缺少正文。')
    return [{location:'正文',text:readText(archive['word/document.xml'],'w:t','','w:p')}]
  }
  const numbered=(pattern:RegExp)=>Object.keys(archive).filter(key=>pattern.test(key))
    .sort((a,b)=>Number(a.match(/\d+/)?.[0])-Number(b.match(/\d+/)?.[0]))
  if(type==='pptx')return numbered(/^ppt\/slides\/slide\d+\.xml$/).map(key=>({
    location:'幻灯片 '+key.match(/\d+/)?.[0],text:readText(archive[key],'a:t',' ','a:p'),
  }))
  const strings:string[]=[]
  if(archive['xl/sharedStrings.xml']){
    let item='', active=false
    xml(archive['xl/sharedStrings.xml'],name=>{if(name==='si')item='';if(name==='t')active=true},input=>{if(active)item+=input},name=>{
      if(name==='t')active=false
      if(name==='si')strings.push(item)
    })
  }
  const parts:MaterialPart[]=[]
  for(const key of numbered(/^xl\/worksheets\/sheet\d+\.xml$/)){
    let output='', type='', value='', active=false
    xml(archive[key],(name,attrs)=>{
      if(name==='c'){type=attrs.t??'';value=''}
      if(name==='v'||name==='t')active=true
    },input=>{if(active)value+=input},name=>{
      if(name==='v'||name==='t')active=false
      if(name==='c')output+=(type==='s'?strings[Number(value)]??'':value)+'\t'
      if(name==='row')output+='\n'
    })
    parts.push({location:'工作表 '+key.match(/\d+/)?.[0],text:output})
  }
  return parts
}

function nativeText(type:string,data:Uint8Array):Promise<MaterialPart[]> {
  if(process.platform==='win32')return windowsText(type,data)
  return new Promise((resolve,reject)=>{
    const child=spawn(join(__dirname,'document-text'),[type],{stdio:['pipe','pipe','ignore'],timeout:20000})
    const chunks:Buffer[]=[]
    let length=0
    child.stdout.on('data',(chunk:Buffer)=>{
      length+=chunk.length
      if(length>12*1024*1024){child.kill();return}
      chunks.push(chunk)
    })
    child.on('error',reject)
    child.stdin.on('error',()=>{})
    child.on('close',code=>{
      if(code!==0){reject(Error('系统无法解析文件。文件可能已加密、损坏或超过限制。'));return}
      try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))}catch(error){reject(error)}
    })
    child.stdin.end(data)
  })
}

export async function parseDocument(type:string,data:Uint8Array):Promise<MaterialPart[]> {
  let parts:MaterialPart[]
  if(['docx','pptx','xlsx'].includes(type))parts=office(type,data)
  else if(['pdf','png','jpg','jpeg'].includes(type))parts=await nativeText(type,data)
  else if(['txt','md','csv'].includes(type))parts=[{location:'正文',text:decode(data)}]
  else throw Error('此文件类型暂不支持。')
  let remaining=500_000
  const clean:MaterialPart[]=[]
  for(const part of parts){
    const text=part.text.replaceAll('\0','').trim()
    if(!text)continue
    if(text.length>remaining)throw Error('文件文字超过索引上限，请拆分后导入。')
    remaining-=text.length
    clean.push({...part,text})
  }
  if(!clean.length)throw Error(type==='pdf'?(process.platform==='win32'?'没有识别出文字，请检查扫描清晰度和 OCR 语言包。':'没有可索引的文字层，请先将扫描件转换为可搜索的 PDF。'):'没有可索引的文字，原文件仍保留。')
  return clean
}

if(parentPort){
  const port=parentPort
  const parse=async()=>workerData.type==='word-layout'?readWordLayout(workerData.bytes,workerData.name):parseDocument(workerData.type,workerData.bytes)
  void parse().then(parts=>port.postMessage({parts}),
    error=>port.postMessage({error:error instanceof Error?error.message:'文件解析失败。'}))
}
