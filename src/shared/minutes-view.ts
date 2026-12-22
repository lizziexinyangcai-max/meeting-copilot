import type {CitationMap} from './types.ts'

const source=/\[\[seg:([a-z\d-]+)\]\]|\[((?:\d{1,3}:)?\d{1,2}:\d{2})\](?!\()/gi

// Presentation only. Editing and evidence lookup retain every original reference.
export function minutesView(content:string,evidence?:CitationMap){
  const blocks=content.split(/(?=^(?:#{1,6}\s+|(?:\*\*)?(?:Q|问)\s*[:：]))/gmi)
  return blocks.flatMap(block=>{
    if(/^#{1,6}\s+|^(?:\*\*)?(?:Q|问)\s*[:：]/i.test(block))return [block]
    return block.split(/(?<=\n)(?=\n)/)
  }).map(block=>{
    let best='',earliest=Infinity
    const text=block.replace(source,(tag,id:string,label:string)=>{
      const ms=id?evidence?.[id]?.startMs:label.split(':').reduce((t,v)=>t*60+Number(v),0)*1000
      if(ms!==undefined&&ms<earliest){best=tag;earliest=ms}
      return ''
    }).replace(/[ \t]+([，。！？；])/g,'$1')
    return best?text.trimEnd()+' '+best+text.slice(text.trimEnd().length):text
  }).join('')
}

export function minutesText(content:string){
  return content.replace(source,'').replace(/[ \t]+([，。！？；])/g,'$1')
}
