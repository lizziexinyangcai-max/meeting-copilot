import {createHash} from 'node:crypto'
import {createReadStream,createWriteStream} from 'node:fs'
import {lstat,mkdir,mkdtemp,rename,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {pipeline} from 'node:stream/promises'
import {setTimeout as delay} from 'node:timers/promises'

const repo='lizziexinyangcai-max/meeting-copilot'
const releases='https://github.com/'+repo+'/releases'
const valid=/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/
export function newer(latest:string,current:string){
  if(!valid.test(latest)||!valid.test(current))throw Error('无法识别版本号。')
  const parts=current.split('.').map(Number)
  for(const [i,value] of latest.split('.').map(Number).entries())if(value!==parts[i])return value>parts[i]
  return false
}
export function installer(version:string,platform=process.platform,arch=process.arch){
  if(!valid.test(version))throw Error('版本号无效。')
  const suffix=platform==='win32'&&arch==='x64'?'Windows-x64-Setup.exe':
    platform==='darwin'&&(arch==='arm64'||arch==='x64')?'macOS-'+arch+'.dmg':''
  return suffix?'Meeting-Copilot-'+version+'-'+suffix:''
}
export function updateURL(version?:string){
  if(!version)return releases+'/latest'
  const asset=installer(version)
  if(!asset)throw Error('请在发行页选择对应版本。')
  return releases+'/download/v'+version+'/'+asset
}
export async function checkUpdate(current:string,request=fetch,portable=false){
  const info=await releaseInfo(request)
  if(info.draft!==false||info.prerelease!==false||typeof info.tag_name!=='string'||!info.tag_name.startsWith('v'))throw Error('未找到正式发布版本。')
  const latest=info.tag_name.slice(1)
  const available=newer(latest,current)
  const file=portable?'Meeting-Copilot-'+latest+'-Windows-x64.zip':installer(latest)
  const ready=available&&file&&Array.isArray(info.assets)&&info.assets.find((a:{name:string;state:string})=>a.name===file&&a.state==='uploaded')
  return {current,latest,available,asset:ready?file:'',portable,digest:String(ready?.digest??''),size:Number(ready?.size??0)}
}

const temporary=(status:number)=>status===408||status===429||status>=500
async function releaseInfo(request:typeof fetch){
  for(let attempt=0;attempt<2;attempt++){
    try{
      const res=await request('https://api.github.com/repos/'+repo+'/releases/latest',{
        credentials:'omit',redirect:'error',signal:AbortSignal.timeout(25000),headers:{Accept:'application/vnd.github+json'}
      })
      if(res.ok)return await res.json()
      await res.body?.cancel()
      if(!temporary(res.status))break
    }catch{/* Retry a dropped metadata request once. */}
    if(!attempt)await delay(1000)
  }
  throw Error('无法检查更新，请稍后再试或打开 GitHub 发行页。')
}

type Release=Awaited<ReturnType<typeof checkUpdate>>
type Options={
  cache?:string; signal?:AbortSignal; idleMs?:number; retryMs?:number; parallelThreshold?:number
  status?:(message:string)=>void
}
class RetryDownload extends Error {}
class RangeUnsupported extends Error {}

async function getAsset(url:string,range:string,signal:AbortSignal,request:typeof fetch){
  const headers:Record<string,string>={'Accept-Encoding':'identity'}
  if(range)headers.Range=range
  for(let i=0;i<5;i++){
    const res=await request(url,{signal,credentials:'omit',redirect:'manual',headers})
      .catch(()=>{throw new RetryDownload()})
    if(![301,302,303,307,308].includes(res.status))return res
    await res.body?.cancel()
    const next=new URL(res.headers.get('location')||'',url)
    if(!['https://github.com','https://release-assets.githubusercontent.com','https://objects.githubusercontent.com'].includes(next.origin)||next.username||next.password)
      throw Error('更新下载地址异常。')
    url=next.href
  }
  throw Error('更新重定向过多。')
}

async function savedBytes(file:string){
  const stat=await lstat(file).catch((err:NodeJS.ErrnoException)=>{
    if(err.code!=='ENOENT')throw err
  })
  if(stat&&(!stat.isFile()||stat.nlink!==1))throw Error('更新缓存文件异常。')
  return stat?.size??0
}

export async function downloadUpdate(release:Release,root:string,progress:(n:number)=>void,request=fetch,options:Options={}){
  const {current,latest,asset,digest,size,portable}=release
  const expected=portable?'Meeting-Copilot-'+latest+'-Windows-x64.zip':installer(latest)
  if(!newer(latest,current)||!asset||asset!==expected||!/^sha256:[a-f0-9]{64}$/.test(digest)||
    !Number.isSafeInteger(size)||size<=0||size>600*1024*1024)throw Error('缺少有效的更新校验信息，请使用官方发行页。')
  const cache=join(options.cache??join(root,'.mc-updates'),digest.slice(7))
  await mkdir(cache,{recursive:true,mode:0o700})
  if(!(await lstat(cache)).isDirectory())throw Error('更新缓存目录异常。')
  const url=releases+'/download/v'+latest+'/'+asset
  const signal=options.signal??new AbortController().signal
  const status=options.status??(()=>{})
  let last=-1
  // Range boundaries are stable across restarts. Each worker owns one append-only file.
  async function transfer(count:number){
    const group=new AbortController()
    const stop=AbortSignal.any([signal,group.signal])
    const lengths=Array<number>(count).fill(0)
    const jobs=lengths.map(async(_,index)=>{
      const first=Math.floor(size*index/count),end=Math.floor(size*(index+1)/count)-1
      const file=join(cache,count+'-'+index+'.part')
      for(let attempt=0;attempt<=3;attempt++){
        stop.throwIfAborted()
        const offset=await savedBytes(file)
        const start=first+offset
        if(start>end+1)throw Error('下载片段大小异常。')
        lengths[index]=offset
        if(start===end+1)return file
        const range=count>1||offset?'bytes='+start+'-'+end:''
        const controller=new AbortController()
        const active=AbortSignal.any([stop,controller.signal])
        // Only a lack of progress times out. Slow but active transfers can keep going.
        const timer=setTimeout(()=>controller.abort(),options.idleMs??45000)
        try{
          const res=await getAsset(url,range,active,request)
          if(temporary(res.status))throw new RetryDownload()
          if(res.status===200&&count>1)throw new RangeUnsupported()
          if(res.status===206){
            if(!range||res.headers.get('content-range')!=='bytes '+start+'-'+end+'/'+size)
              throw Error('下载片段范围异常，已停止更新。')
          }else if(res.status===200){
            lengths[index]=0
          }else throw Error('安装包下载失败，请稍后重新检查版本。')
          if(!res.body)throw new RetryDownload()
          if(!lengths[index])await rm(file,{force:true})
          const reader=res.body.getReader()
          async function* stream(){
            try{
              for(;;){
                const {done,value}=await reader.read().catch(()=>{throw new RetryDownload()})
                if(done)break
                if(!value.length)continue
                timer.refresh()
                lengths[index]+=value.length
                if(lengths[index]>end-first+1)throw Error('安装包大小异常。')
                const percent=Math.min(99,Math.floor(lengths.reduce((a,b)=>a+b,0)*100/size))
                if(percent!==last)progress(last=percent)
                yield value
              }
            }finally{await reader.cancel().catch(()=>{})}
          }
          await pipeline(stream(),createWriteStream(file,{flags:lengths[index]?'a':'wx',mode:0o600}),{signal:active})
          if(lengths[index]!==end-first+1)throw new RetryDownload()
          return file
        }catch(error){
          stop.throwIfAborted()
          if(!(error instanceof RetryDownload)&&!controller.signal.aborted)throw error
          if(attempt===3)throw Error('下载中断或文件大小不完整。进度已保留，请重新检查更新后继续。')
          status('网络中断，正在重试 '+(attempt+1)+'/3')
        }finally{clearTimeout(timer);controller.abort()}
        await delay((options.retryMs??1000)*2**attempt,undefined,{signal:stop})
        status('正在续传')
      }
      throw Error('安装包下载失败。')
    })
    try{return await Promise.all(jobs)}
    catch(error){group.abort();await Promise.allSettled(jobs);throw error}
  }

  const parallel=size>=(options.parallelThreshold??24*1024*1024)&&!await savedBytes(join(cache,'1-0.part'))
  status(parallel?'正在分段下载':'正在下载')
  const parts=await transfer(parallel?3:1).catch(error=>{
    if(!(error instanceof RangeUnsupported))throw error
    status('正在使用单连接下载')
    return transfer(1)
  })
  signal.throwIfAborted()
  status('正在校验安装包')
  await mkdir(root,{recursive:true})
  const dir=await mkdtemp(join(root,'Meeting-Copilot-'))
  const tmp=join(dir,'download.part'),dest=join(dir,asset)
  const hash=createHash('sha256')
  let total=0
  async function* combine(){
    for(const file of parts){
      for await(const chunk of createReadStream(file)){
        total+=chunk.length
        hash.update(chunk)
        yield chunk
      }
    }
  }
  try{
    await pipeline(combine(),createWriteStream(tmp,{flags:'wx',mode:0o600}),{signal})
    if(total!==size||'sha256:'+hash.digest('hex')!==digest){
      await rm(cache,{recursive:true,force:true})
      throw Error('安装包校验失败，已清除本次缓存，请重新下载。')
    }
    signal.throwIfAborted()
    await rename(tmp,dest)
  }catch(error){await rm(dir,{recursive:true,force:true});throw error}
  await rm(cache,{recursive:true,force:true}).catch(()=>{})
  progress(100)
  return dest
}
