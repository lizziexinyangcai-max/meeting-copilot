// Only ArtificialWatch's CC BY 4.0 percentiles. No raw scores or vendor API keys.
export const boardFeed='https://artificialwatch.com/data/bench-index.json'
export const awCredit='https://artificialwatch.com/benchmarks'
export const awLicence='https://creativecommons.org/licenses/by/4.0/'
export type Percentiles={generatedAt:string;asOf:string;models:[name:string,vendor:string,percentile:number][]}
export type IndexMode='cache'|'check'|'refresh'
export type PublicIndex={snapshot:Percentiles;checkedAt:number;status:'bundled'|'cached'|'updated'|'offline'|'unsaved'|'busy'}
const invalid='公开榜单格式或授权信息有变化。'
function assert(ok:unknown):asserts ok{if(!ok)throw Error(invalid)}
const record=(v:unknown)=>v&&typeof v==='object'?v as Record<string,unknown>:{}
function iso(value:unknown){
  assert(typeof value==='string'&&Number.isFinite(Date.parse(value))&&value.endsWith('Z'))
  return new Date(value).toISOString()
}
function label(value:unknown){
  assert(typeof value==='string'&&value.trim().length>0&&value.length<=120&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value))
  return value.trim()
}

export function validateSnapshot(input:unknown):Percentiles{
  const data=record(input)
  const generatedAt=iso(data.generatedAt),asOf=iso(data.asOf)
  assert(asOf<=generatedAt&&Array.isArray(data.models)&&data.models.length>=5&&data.models.length<=1000)
  const names=new Set<string>()
  const models=data.models.map((row):Percentiles['models'][number]=>{
    assert(Array.isArray(row)&&row.length===3)
    const name=label(row[0]),vendor=label(row[1]),value=row[2]
    assert(typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=100)
    const key=JSON.stringify([name,vendor])
    assert(!names.has(key))
    names.add(key)
    return [name,vendor,value]
  }).sort((a,b)=>b[2]-a[2])
  assert(models[0][2]>models.at(-1)![2])
  return {generatedAt,asOf,models}
}

export function fromWatch(input:unknown):Percentiles{
  const data=record(input)
  assert(data.license===awLicence&&data.url===awCredit&&data.name==='ArtificialWatch Bench Index')
  assert(Array.isArray(data.sources)&&Array.isArray(data.models))
  const aa=data.sources.filter(x=>x?.id==='aa')
  assert(aa.length===1&&aa[0].url==='https://artificialanalysis.ai/leaderboards/models'&&/intelligence index/i.test(aa[0].scale))
  const models=data.models.flatMap(item=>{
    const aa=item?.scores?.aa
    if(aa==null)return []
    return [[item.name,item.vendor,aa.percentile]]
  })
  return validateSnapshot({generatedAt:data.generatedAt,asOf:aa[0].asOf,models})
}
export function percentileRows(snapshot:Percentiles){
  let rank=0
  return snapshot.models.map(([name,creator,score],i)=>{
    if(i===0||snapshot.models[i-1][2]!==score)rank=i+1
    return {name,creator,score,rank}
  })
}
