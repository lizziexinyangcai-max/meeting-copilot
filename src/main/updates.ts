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
export async function checkUpdate(current:string,request=fetch){
  const res=await request('https://api.github.com/repos/'+repo+'/releases/latest',{
    credentials:'omit',redirect:'error',signal:AbortSignal.timeout(12000),headers:{Accept:'application/vnd.github+json'}
  })
  if(!res.ok)throw Error('无法检查更新，请稍后再试或打开 GitHub 发行页。')
  const info=await res.json()
  if(info.draft!==false||info.prerelease!==false||typeof info.tag_name!=='string'||!info.tag_name.startsWith('v'))throw Error('未找到正式发布版本。')
  const latest=info.tag_name.slice(1)
  const available=newer(latest,current)
  const file=installer(latest)
  const ready=available&&file&&Array.isArray(info.assets)&&info.assets.some((a:{name:string;state:string})=>a.name===file&&a.state==='uploaded')
  return {current,latest,available,asset:ready?file:''}
}
