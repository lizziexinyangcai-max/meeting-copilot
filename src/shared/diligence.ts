import type { AgendaItem, LiveInsights } from './types.ts'

const normalize=(value:string)=>value.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')

export function similarQuestion(left:string,right:string){
  const a=normalize(left),b=normalize(right)
  if(!a||!b)return false
  if(a===b)return true
  if(Math.min(a.length,b.length)<8)return false
  if(a.includes(b)||b.includes(a))return true
  const grams=(value:string)=>new Set(Array.from({length:value.length-1},(_,i)=>value.slice(i,i+2)))
  const x=grams(a),y=grams(b)
  return [...x].filter(item=>y.has(item)).length/Math.max(x.size,y.size)>=0.7
}

export function agendaLines(value:string,old:AgendaItem[]=[]):AgendaItem[]{
  if(typeof value!=='string'||value.length>32000)throw Error('请将清单控制在 32,000 字以内。')
  const items=new Map<string,AgendaItem>()
  for(const line of value.split(/\r?\n/)){
    const text=line.replace(/^\s*(?:[-*•]+\s*(?:\[[ xX]?\])?|\d{1,3}[、)）.．](?!\d))\s*/,'').trim()
    const key=normalize(text)
    if(!key||items.has(key))continue
    if(text.length>400||items.size>=100)throw Error('最多 100 个问题，每行一个，不超过 400 字。')
    items.set(key,{text,done:old.some(item=>item.done&&normalize(item.text)===key)})
  }
  return [...items.values()]
}

export function expansionSuggestions(input:string,answer:string){
  const existing=agendaLines(input).map(x=>x.text)
  const result:string[]=[]
  for(const item of agendaLines(answer)){
    if(!/[?？]$/.test(item.text)||[...existing,...result].some(old=>similarQuestion(old,item.text)))continue
    result.push(item.text)
    if(result.length>=8)break
  }
  if(!result.length)throw Error('模型没有返回可用的新问题，请调整问题后重试。')
  return result
}

export function visibleQuestions(insights:LiveInsights,additionalChecks:string[]=[],agenda:AgendaItem[]=[]){
  const checks=[...agenda.map(item=>item.text),...additionalChecks,...(insights.findings??[]).filter(item=>item.kind==='gap'||item.kind==='contradiction').map(item=>item.text)]
  return insights.questions.filter(item=>item.status!=='open'||!checks.some(check=>similarQuestion(check,item.question)))
}

export function reviewSections(content:string) {
  let collecting=false,level=0
  const items:string[]=[]
  for(const line of content.split('\n')){
    const heading=line.match(/^(#{1,6})\s+(.+)$/)
    if(heading&&/(待核实|识别及修正|待验证|尚待确认)/.test(heading[2])){collecting=true;level=heading[1].length}
    else if(heading&&heading[1].length<=level)collecting=false
    if(collecting)items.push(line)
  }
  return items
}
