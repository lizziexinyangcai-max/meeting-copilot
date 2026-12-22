import { unzipSync } from 'fflate'
import { SaxesParser } from 'saxes'
import type { WordLayout, WordTextStyle } from '../shared/types.ts'

const number=(value:unknown,min:number,max:number)=>{
  if(typeof value!=='string'&&typeof value!=='number')return
  const n=Number(value)
  return Number.isInteger(n)&&n>=min&&n<=max?n:undefined
}
const name=(value:unknown)=>typeof value==='string'?value.trim().slice(0,180)||undefined:undefined
const alignment=(value:unknown)=>value==='left'||value==='center'||value==='right'||value==='both'?value:undefined
const color=(value:unknown)=>typeof value==='string'&&/^[\dA-F]{6}$/i.test(value)?value:undefined
const clean=<T extends object>(value:T)=>Object.fromEntries(Object.entries(value).filter(([,field])=>field!==undefined)) as T

function normalizeStyle(input?:WordTextStyle|null):WordTextStyle{
  if(!input)return {}
  return clean({font:name(input.font),eastAsia:name(input.eastAsia),size:number(input.size,10,192),
    bold:typeof input.bold==='boolean'?input.bold:undefined,color:color(input.color),alignment:alignment(input.alignment),
    before:number(input.before,0,6000),after:number(input.after,0,6000),line:number(input.line,100,1440)})
}

export function normalizeWordLayout(input?:WordLayout):WordLayout|undefined{
  if(!input||!name(input.name))return undefined
  const page=input.page
  return {name:name(input.name)!,...(input.directHeading?{directHeading:normalizeStyle(input.directHeading)}:{}),body:normalizeStyle(input.body),title:normalizeStyle(input.title),
    headings:Array.isArray(input.headings)?input.headings.slice(0,6).map(style=>normalizeStyle(style??{})):[],
    ...(page?{page:clean({width:number(page.width,3000,40000),height:number(page.height,3000,40000),
      landscape:page.landscape===true,top:number(page.top,0,6000),bottom:number(page.bottom,0,6000),
      left:number(page.left,0,6000),right:number(page.right,0,6000)})}:{})}
}

type Style={name?:string;base?:string;outline?:number;properties:WordTextStyle}
type Attr=Record<string,string>
function properties(style:WordTextStyle,tag:string,a:Attr,theme:{body:WordTextStyle;title:WordTextStyle}){
  const value=a['w:val']
  if(tag==='w:rFonts'){
    const fallback=(entry:string)=>/^(major|minor)/.test(entry)?theme[entry.startsWith('major')?'title':'body']:undefined
    const font=a['w:ascii']??a['w:hAnsi']??fallback(a['w:asciiTheme']??a['w:hAnsiTheme']??'')?.font
    const cn=a['w:eastAsia']??fallback(a['w:eastAsiaTheme']??'')?.eastAsia
    if(font)style.font=font
    if(cn)style.eastAsia=cn
  }
  if(tag==='w:sz')style.size=number(value,10,192)
  if(tag==='w:b')style.bold=!['0','off','false'].includes(value)
  if(tag==='w:color')style.color=color(value)
  if(tag==='w:jc')style.alignment=alignment(value)
  if(tag==='w:spacing'){
    Object.assign(style,clean({before:number(a['w:before'],0,6000),after:number(a['w:after'],0,6000),
      line:a['w:lineRule']&&a['w:lineRule']!=='auto'?undefined:number(a['w:line'],100,1440)}))
  }
}

export function readWordLayout(bytes:Uint8Array,fileName:string):WordLayout{
  let size=0
  const archive=unzipSync(bytes,{filter:file=>{
    if(!['word/styles.xml','word/document.xml','word/theme/theme1.xml'].includes(file.name))return false
    size+=file.originalSize
    if(size>12*1024*1024)throw Error('Word 模板的结构数据过大。')
    return true
  }})
  if(!archive['word/document.xml'])throw Error('请选择包含正文结构的 DOCX 文件。')
  const parse=(path:string,start:(tag:string,attributes:Attr)=>void,end:(tag:string)=>void)=>{
    if(!archive[path])return
    const sax=new SaxesParser()
    sax.on('doctype',()=>{throw Error('不支持此 Word 模板的 XML 声明。')})
    sax.on('opentag',tag=>start(tag.name,tag.attributes))
    sax.on('closetag',tag=>end(tag.name))
    sax.write(new TextDecoder().decode(archive[path])).close()
  }
  const theme:{body:WordTextStyle;title:WordTextStyle}={body:{},title:{}}
  let fontSet:WordTextStyle|undefined
  parse('word/theme/theme1.xml',(tag,a)=>{
    if(tag==='a:minorFont')fontSet=theme.body
    if(tag==='a:majorFont')fontSet=theme.title
    if(fontSet&&tag==='a:latin'&&a.typeface)fontSet.font=a.typeface
    if(fontSet&&((tag==='a:ea'&&!fontSet.eastAsia)||tag==='a:font'&&a.script==='Hans')&&a.typeface)fontSet.eastAsia=a.typeface
  },tag=>{if(tag==='a:majorFont'||tag==='a:minorFont')fontSet=undefined})
  const styles=new Map<string,Style>(),defaults:WordTextStyle={}
  let active:Style|undefined, inDefaults=false, normal='Normal'
  parse('word/styles.xml',(tag,a)=>{
    if(tag==='w:docDefaults')inDefaults=true
    if(tag==='w:style'&&a['w:type']==='paragraph'){
      const id=a['w:styleId']
      active={properties:{}};styles.set(id,active)
      if(a['w:default']==='1')normal=id
    }
    const into=active?.properties??(inDefaults?defaults:undefined)
    if(into)properties(into,tag,a,theme)
    if(active&&tag==='w:name')active.name=a['w:val']
    if(active&&tag==='w:basedOn')active.base=a['w:val']
    if(active&&tag==='w:outlineLvl')active.outline=number(a['w:val'],0,5)
  },tag=>{if(tag==='w:style')active=undefined;if(tag==='w:docDefaults')inDefaults=false})
  const resolve=(id:string,seen=new Set<string>()):WordTextStyle=>{
    const item=styles.get(id)
    if(!item||seen.has(id))return {}
    seen.add(id)
    return {...(item.base?resolve(item.base,seen):{}),...clean(item.properties)}
  }
  const plain:WordTextStyle[]=[]
  const samples=new Map<string,WordTextStyle>()
  const page:NonNullable<WordLayout['page']>={}
  let current:WordTextStyle|undefined, paragraphStyle=normal, hasText=false, sections=0
  parse('word/document.xml',(tag,a)=>{
    if(tag==='w:p'){current={};paragraphStyle=normal;hasText=false}
    if(tag==='w:pStyle')paragraphStyle=a['w:val']??normal
    // A representative first text run can override the named paragraph style.
    if(current&&!hasText)properties(current,tag,a,theme)
    if(tag==='w:t')hasText=true
    if(tag==='w:sectPr')sections++
    if(sections===1&&tag==='w:pgSz')Object.assign(page,{width:a['w:w'],height:a['w:h'],landscape:a['w:orient']==='landscape'})
    if(sections===1&&tag==='w:pgMar')Object.assign(page,{top:a['w:top'],right:a['w:right'],bottom:a['w:bottom'],left:a['w:left']})
  },tag=>{
    if(tag==='w:p'){
      if(current&&hasText&&!samples.has(paragraphStyle))samples.set(paragraphStyle,current)
      if(current&&hasText&&paragraphStyle===normal)plain.push(clean(current))
      current=undefined
    }
  })
  const selected=(id:string)=>({...resolve(id),...clean(samples.get(id)??{})})
  const body={...theme.body,...clean(defaults),...selected(normal)}
  const headingIds=[...styles.keys(),...samples.keys()]
  const headings=Array.from({length:6},(_,i)=>{
    const exact=headingIds.find(id=>new RegExp('^(heading|标题)\\s*'+(i+1)+'$','i').test(id)||styles.get(id)?.outline===i)
    return exact?selected(exact):{}
  })
  const titleId=headingIds.find(id=>/^(title|标题)$/i.test(id)||/^title$/i.test(styles.get(id)?.name??''))
  // Some files encode all three roles directly on Normal paragraphs.
  const first=plain[0]
  const frequent=(items:WordTextStyle[])=>{
    const counts=new Map<string,number>()
    let best:WordTextStyle|undefined,max=0
    for(const style of items){
      const key=JSON.stringify(style), count=(counts.get(key)??0)+1
      counts.set(key,count)
      if(count>max){best=style;max=count}
    }
    return best
  }
  const prose=frequent(plain.slice(1).filter(s=>!s.bold&&s.alignment!=='center'))
  const question=frequent(plain.slice(1).filter(s=>s.bold&&s.alignment!=='center'))
  if(first?.alignment==='center'&&first.bold&&prose&&question&&(first.size??0)>(prose.size??0)){
    const base={...theme.body,...clean(defaults),...resolve(normal)}
    return normalizeWordLayout({name:fileName,page,headings,title:{...base,...first},
      body:{...base,...prose},directHeading:{...base,...question}})!
  }
  return normalizeWordLayout({name:fileName,body,title:titleId?selected(titleId):headings[0],headings,page})!
}
