import type { LiveInsights } from './types.ts'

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

export function visibleQuestions(insights:LiveInsights,additionalChecks:string[]=[]){
  const checks=[...additionalChecks,...(insights.findings??[]).filter(item=>item.kind==='gap'||item.kind==='contradiction').map(item=>item.text)]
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
