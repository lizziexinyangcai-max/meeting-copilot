import type { AppEvent, Commands, DesktopApi } from '../shared/types'

export const browserEdition=location.protocol==='http:' || location.protocol==='https:'
export const windowsDesktop=!browserEdition&&(window as Window & {copilot?:DesktopApi}).copilot?.platform==='win32'
let capability=''
const client=browserEdition?crypto.randomUUID():''
if(browserEdition){
  const supplied=location.hash.match(/^#access=([a-f0-9]{64})$/)?.[1]
  if(supplied){
    sessionStorage.setItem('mc-web-access',supplied)
    history.replaceState(null,'',location.pathname)
  }
  capability=sessionStorage.getItem('mc-web-access')??''
}

const path=(value:string)=>'/access/'+capability+value
const headers=()=>({'X-MC-Client':client,'X-MC-Access':capability})

function bytes(buffer:ArrayBuffer) {
  return btoa(Array.from(new Uint8Array(buffer),byte=>String.fromCharCode(byte)).join(''))
}

async function response<T>(res:Response):Promise<T> {
  const result=await res.json().catch(()=>({error:'本机网页服务已断开，请重新打开启动器。'}))
  if(!res.ok || result.error)throw Error(result.error || '本机操作失败。')
  return result.value as T
}

async function rpc(command:string,args:unknown[]) {
  if(!capability)throw Error('请从「启动 Meeting Copilot 网页版」打开本机工作台。')
  return response(await fetch('/api/rpc',{method:'POST',headers:{'Content-Type':'application/json',...headers()},
    body:JSON.stringify({command,args}),keepalive:command==='note:save' && JSON.stringify(args).length<12000}))
}

function choose(accept?:string,directory=false):Promise<File[]> {
  return new Promise(resolve=>{
    const input=document.createElement('input')
    input.type='file'
    input.style.display='none'
    if(directory)input.webkitdirectory=true
    if(accept)input.accept=accept
    input.addEventListener('change',()=>complete(Array.from(input.files??[])),{once:true})
    input.addEventListener('cancel',()=>complete([]),{once:true})
    const complete=(files:File[])=>{input.remove();resolve(files)}
    document.body.append(input)
    input.click()
  })
}

async function importRecording(id:string) {
  const [file]=await choose('.wav,.mp3,.m4a,.aac,.aiff,.flac')
  if(!file)return false
  return response(await fetch('/api/import/'+encodeURIComponent(id),{
    method:'POST',headers:{...headers(),'X-MC-File':encodeURIComponent(file.name)},body:file,
  }))
}

async function restore() {
  const files=await choose(undefined,true)
  if(!files.length)return false
  const selected=files.map(file=>({file,relative:file.webkitRelativePath.split('/').slice(1).join('/')}))
  if(!selected.some(file=>file.relative==='meeting-copilot-backup.json'))throw Error('请选择解压后的 Meeting Copilot 备份文件夹。')
  if(!confirm('恢复所选备份？现有网页资料会另行保存在本机。'))return false
  const ticket=String(await rpc('web:restore-begin',[]))
  try {
    for(const {file,relative} of selected){
      const allowed=relative==='meeting-copilot-backup.json'||relative==='meetings.sqlite'||/^audio\/[0-9a-f-]{36}\/(?:mic|system|import|originals)\/[^/]+$/.test(relative) && !relative.endsWith('/.DS_Store')
      if(!allowed)continue
      await response(await fetch('/api/restore/'+ticket,{method:'POST',headers:{...headers(),'X-MC-File':encodeURIComponent(relative)},body:file}))
    }
    const result=await rpc('web:restore-finish',[ticket])
    setTimeout(()=>location.reload(),100)
    return result
  }catch(error){
    void rpc('web:restore-cancel',[ticket]).catch(()=>{})
    throw error
  }
}

function download(href:string) {
  const anchor=document.createElement('a')
  anchor.href=path('/download/'+href)
  anchor.download=''
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  return true
}

export async function importDesktopLibrary() {
  return rpc('web:import-desktop',[])
}

export function webAudio(id:string,source:string,version:string) {
  return path('/audio/'+encodeURIComponent(id)+'/'+encodeURIComponent(source)+'?v='+encodeURIComponent(version))
}

export function webCaptureAlive(id:string) {
  void rpc('web:capture-heartbeat',[id]).catch(()=>{})
}

export function browserApi():DesktopApi {
  return {
    async invoke<K extends keyof Commands>(command:K,...args:Commands[K]['a']):Promise<Commands[K]['r']> {
      if(command==='capture:import')return await importRecording(String(args[0])) as Commands[K]['r']
      if(command==='backup:restore')return await restore() as Commands[K]['r']
      if(command==='export:meeting'||command==='backup:create'){
        const ticket=String(await rpc(command,args))
        return download(ticket) as Commands[K]['r']
      }
      if(command==='capture:write'){
        const [id,part]=args as Commands['capture:write']['a']
        const tracks=Object.fromEntries(Object.entries(part.tracks).map(([source,buffer])=>[source,bytes(buffer)]))
        return await rpc(command,[id,{startFrame:part.startFrame,tracks}]) as Commands[K]['r']
      }
      if(command==='capture:stream'){
        const [id,start,pcm,source]=args as Commands['capture:stream']['a']
        return await rpc(command,[id,start,bytes(pcm),source]) as Commands[K]['r']
      }
      return await rpc(command,args) as Commands[K]['r']
    },
    subscribe(listener:(event:AppEvent)=>void){
      if(!capability)return ()=>{}
      const source=new EventSource(path('/events'))
      source.onmessage=message=>{
        try {listener(JSON.parse(message.data) as AppEvent)}catch {}
      }
      return ()=>source.close()
    },
  }
}
