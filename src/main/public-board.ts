import { randomUUID } from 'node:crypto'
import { readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { boardFeed, fromWatch, validateSnapshot, type IndexMode, type Percentiles, type PublicIndex } from '../shared/aw-index.ts'
import { bundledIndex } from '../shared/aw-snapshot.ts'

const hour=3_600_000
const maximum=2_000_000
const baseline=validateSnapshot(bundledIndex)
export type BoardFetch=(url:string,init:RequestInit)=>Promise<Response>

async function download(request:BoardFetch){
  const response=await request(boardFeed,{
    method:'GET',credentials:'omit',redirect:'error',cache:'no-store',
    headers:{Accept:'application/json'},signal:AbortSignal.timeout(15_000),
  })
  if(!response.ok||!response.body||Number(response.headers.get('content-length'))>maximum){
    await response.body?.cancel()
    throw Error('榜单暂不可用')
  }
  const reader=response.body.getReader()
  const chunks:Uint8Array[]=[]
  let total=0
  try{
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      total+=value.byteLength
      if(total>maximum)throw Error('榜单超过大小限制')
      chunks.push(value)
    }
  }finally{await reader.cancel().catch(()=>{})}
  return fromWatch(JSON.parse(Buffer.concat(chunks).toString('utf8')))
}

function acceptable(next:Percentiles,current:Percentiles,now:number){
  return next.asOf>=current.asOf&&next.generatedAt>=current.generatedAt&&
    Date.parse(next.generatedAt)<=now+hour&&next.models.length>=current.models.length/2
}

// A single cache per local installation, outside the meeting library and its backups.
export function publicBoard(directory:string,options:{
  request?:BoardFetch;now?:()=>number;busy?:()=>boolean;offline?:boolean
}={}){
  const path=join(directory,'aw-percentiles.json')
  const now=options.now??Date.now
  let current:PublicIndex={snapshot:baseline,checkedAt:0,status:'bundled'}
  let running:Promise<PublicIndex>|undefined
  let retryAt=0
  let timer:ReturnType<typeof setInterval>|undefined
  const ready=readFile(path,'utf8').then(text=>{
    const {checkedAt,snapshot}=JSON.parse(text)
    const validated=validateSnapshot(snapshot)
    if(Number.isSafeInteger(checkedAt)&&checkedAt>0&&checkedAt<=now()&&acceptable(validated,baseline,now())){
      current={checkedAt,snapshot:validated,status:'cached'}
    }
  }).catch(()=>{}) // First run or damaged local cache: render the bundled snapshot.

  async function refresh():Promise<PublicIndex>{
    let snapshot:Percentiles
    try{
      snapshot=await download(options.request??fetch)
      if(!acceptable(snapshot,current.snapshot,now()))throw Error('榜单时间倒退或内容不完整')
    }catch{
      retryAt=now()+hour
      current={...current,status:'offline'}
      return current
    }
    const checkedAt=now()
    const temp=path+'.'+randomUUID()+'.part'
    let status:PublicIndex['status']='updated'
    try{
      await writeFile(temp,JSON.stringify({checkedAt,snapshot}),{flag:'wx',mode:0o600})
      await rename(temp,path)
    }catch{
      await unlink(temp).catch(()=>{})
      status='unsaved'
    }
    retryAt=0
    current={checkedAt,snapshot,status}
    return current
  }
  async function get(mode:IndexMode){
    await ready
    if(mode==='cache')return current
    if(mode!=='check'&&mode!=='refresh')throw Error('无法识别榜单操作。')
    if(options.offline)return current
    if(running)return running
    if(mode==='check'&&(now()<retryAt||current.checkedAt>0&&now()-current.checkedAt<24*hour))return current
    if(options.busy?.())return {...current,status:'busy' as const}
    running=refresh().finally(()=>{running=undefined})
    return running
  }
  // Only start polling after the public list has been used. No OS-level background job.
  function start(){
    if(timer||options.offline)return
    timer=setInterval(()=>{void get('check')},hour)
    timer.unref?.()
  }
  return {
    get(mode:IndexMode){
      if(mode==='check'||mode==='refresh')start()
      return get(mode)
    },
    close(){clearInterval(timer);timer=undefined},
  }
}
