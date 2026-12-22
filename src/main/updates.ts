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
  const res=await request('https://api.github.com/repos/'+repo+'/releases/latest',{
    credentials:'omit',redirect:'error',signal:AbortSignal.timeout(12000),headers:{Accept:'application/vnd.github+json'}
  })
  if(!res.ok)throw Error('无法检查更新，请稍后再试或打开 GitHub 发行页。')
  const info=await res.json()
  if(info.draft!==false||info.prerelease!==false||typeof info.tag_name!=='string'||!info.tag_name.startsWith('v'))throw Error('未找到正式发布版本。')
  const latest=info.tag_name.slice(1)
  const available=newer(latest,current)
  const file=portable?'Meeting-Copilot-'+latest+'-Windows-x64.zip':installer(latest)
  const ready=available&&file&&Array.isArray(info.assets)&&info.assets.find((a:{name:string;state:string})=>a.name===file&&a.state==='uploaded')
  return {current,latest,available,asset:ready?file:'',portable,digest:String(ready?.digest??''),size:Number(ready?.size??0)}
}

import {createHash} from 'node:crypto'
import {createWriteStream} from 'node:fs'
import {mkdir,mkdtemp,rename,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {pipeline} from 'node:stream/promises'

type Release=Awaited<ReturnType<typeof checkUpdate>>
export async function downloadUpdate(release:Release,root:string,progress:(n:number)=>void,request=fetch){
  const {current,latest,asset,digest,size,portable}=release
  const expected=portable?'Meeting-Copilot-'+latest+'-Windows-x64.zip':installer(latest)
  if(!newer(latest,current)||!asset||asset!==expected||!/^sha256:[a-f0-9]{64}$/.test(digest)||
    !Number.isSafeInteger(size)||size<=0||size>600*1024*1024)throw Error('缺少有效的更新校验信息，请使用官方发行页。')
  const signal=AbortSignal.timeout(20*60*1000)
  let url=releases+'/download/v'+latest+'/'+asset
  for(let i=0;i<5;i++){
    const res=await request(url,{signal,credentials:'omit',redirect:'manual'})
    if([301,302,303,307,308].includes(res.status)){
      await res.body?.cancel()
      const next=new URL(res.headers.get('location')||'',url)
      if(!['https://github.com','https://release-assets.githubusercontent.com','https://objects.githubusercontent.com'].includes(next.origin)||next.username||next.password)
        throw Error('更新下载地址异常。')
      url=next.href
      continue
    }
    if(res.status!==200||!res.body)throw Error('安装包下载失败。')
    await mkdir(root,{recursive:true})
    const dir=await mkdtemp(join(root,'Meeting-Copilot-'))
    const tmp=join(dir,'download.part'),dest=join(dir,asset)
    const hash=createHash('sha256')
    let total=0,last=-1
    try{
      const body=res.body
      async function* verified(){
        const reader=body.getReader()
        try{
          for(;;){
            const {done,value}=await reader.read()
            if(done)break
            total+=value.length
            if(total>size)throw Error('安装包大小异常。')
            hash.update(value)
            const percent=Math.floor(total*100/size)
            if(percent!==last)progress(last=percent)
            yield value
          }
        }finally{await reader.cancel().catch(()=>{})}
      }
      await pipeline(verified(),createWriteStream(tmp,{flags:'wx',mode:0o600}),{signal})
      if(total!==size||'sha256:'+hash.digest('hex')!==digest)throw Error('安装包校验失败，已停止更新。')
      await rename(tmp,dest)
      return dest
    }catch(error){
      await rm(tmp,{force:true})
      throw error
    }
  }
  throw Error('更新重定向过多。')
}
