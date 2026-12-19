export type Board={version:number;rows:{name:string;creator:string;score:number;rank:number}[]}
export const invalidBoard='榜单数据不完整，请使用同一版本的全部 AA 数据页。'
export const maxPages=15
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'?value as Record<string,unknown>:{}

export function pageInfo(data:unknown){
  const {page,total_pages,has_more}=object(object(data).pagination)
  if(typeof page!=='number'||!Number.isInteger(page)||page<1||typeof total_pages!=='number'||
    !Number.isInteger(total_pages)||total_pages<page||has_more!==(page<total_pages))throw Error(invalidBoard)
  if(total_pages>maxPages)throw Error('榜单超过 15 页，请打开官方榜单查看。')
  return {page,total:total_pages}
}

export function buildBoard(pages:unknown[]):Board{
  const entries=new Map<string,Board['rows'][number]>()
  const seen=new Set<number>()
  let version=0
  for(const data of pages){
    const {page,total}=pageInfo(data)
    const {intelligence_index_version:index,data:items}=object(data)
    if(total!==pages.length||seen.has(page)||typeof index!=='number'||!Number.isFinite(index)||
      index<=0||(version&&version!==index)||!Array.isArray(items)||!items.length)throw Error(invalidBoard)
    seen.add(page)
    version=index
    for(const item of items){
      const score=item?.evaluations?.artificial_analysis_intelligence_index
      if(score==null)continue
      if(!Number.isFinite(score)||typeof item.id!=='string'||!item.id||typeof item.name!=='string'||!item.name.trim())throw Error(invalidBoard)
      const creator=item.model_creator?.name
      const old=entries.get(item.id)
      if(old&&old.score!==score)throw Error(invalidBoard)
      entries.set(item.id,{score,name:item.name.slice(0,160),creator:typeof creator==='string'?creator.slice(0,80):'',rank:0})
    }
  }
  const rows=[...entries.values()].sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name))
  if(!rows.length)throw Error(invalidBoard)
  rows.forEach((row,i)=>row.rank=i&&row.score===rows[i-1].score?rows[i-1].rank:i+1)
  return {version,rows}
}

export type Reading=Omit<Board,'version'>&{version:string;checked:string;source:string}
export const liveRefreshMs=24*60*60*1000
export function expired(checked:string,now=Date.now()){
  return now-Date.parse(checked)>=8*liveRefreshMs
}
export function reading(value:unknown,now=Date.now()):Reading{
  const {checked,source,version,models}=object(value)
  if(typeof checked!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(checked)||!Number.isFinite(Date.parse(checked))||
    new Date(checked).toISOString().slice(0,10)!==checked||Date.parse(checked)>now+14*3600000||
    typeof source!=='string'||!/^https:\/\/artificialanalysis\.ai\/(leaderboards\/models|articles\/[a-z0-9-]+)$/.test(source)||
    typeof version!=='string'||!/^\d{1,2}\.\d{1,2}$/.test(version)||!Array.isArray(models)||models.length<2||models.length>20)
    throw Error(invalidBoard)
  const names=new Set<string>()
  const rows=models.map(row=>{
    if(!Array.isArray(row)||row.length!==4||
      !row.slice(0,3).every(field=>typeof field==='string'&&field.length<=100&&!/[\u0000-\u001f]/.test(field))||
      !row[0].trim()||!row[1].trim()||!Number.isFinite(row[3])||row[3]<0||row[3]>100)throw Error(invalidBoard)
    const name=row[1].trim()+(row[2]?' · '+row[2].trim():'')
    if(names.has(name))throw Error(invalidBoard)
    names.add(name)
    return {creator:String(row[0]).trim(),name,score:Number(row[3]),rank:0}
  })
  rows.sort((a,b)=>b.score-a.score)
  rows.forEach((row,i)=>row.rank=i&&row.score===rows[i-1].score?rows[i-1].rank:i+1)
  return {version,rows,checked,source}
}
