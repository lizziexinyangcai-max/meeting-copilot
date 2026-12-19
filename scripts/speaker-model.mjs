import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile, rename, cp } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const path='work/speaker-model.onnx'
const url='https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx'
export const speakerDigest='53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b'
function verify(bytes){
  if(createHash('sha256').update(bytes).digest('hex')!==speakerDigest)
    throw Error('音色模型校验失败，未加载。请重新执行 npm run setup:speakers。')
}
if(process.argv[1]===fileURLToPath(import.meta.url)&&process.argv.includes('--download')){
  const res=await fetch(url,{signal:AbortSignal.timeout(120000)})
  if(!res.ok)throw Error('下载音色模型失败 HTTP '+res.status)
  const bytes=Buffer.from(await res.arrayBuffer())
  verify(bytes)
  await mkdir('work',{recursive:true})
  await writeFile(path+'.part',bytes)
  await rename(path+'.part',path)
  console.log('中英双语音色模型已校验，重新构建后启用。')
}
export async function stageSpeakerModel(dest,windows=false){
  if(!existsSync(path)){
    console.warn('未安装本机音色模型，将使用转写服务原始标签。可执行 npm run setup:speakers 后重新构建。')
    return
  }
  const data=await readFile(path)
  verify(data)
  await writeFile(join(dest,'speaker-model.onnx'),data)
  const native=windows?'sherpa-onnx-win-x64':'sherpa-onnx-darwin-'+process.arch
  for(const name of ['sherpa-onnx-node',native]){
    if(windows&&name===native&&!existsSync(join('node_modules',name,'sherpa-onnx.node'))){
      const pkg=JSON.parse(await readFile('package-lock.json','utf8')).packages['node_modules/'+name]
      const archive='work/sherpa-win.tgz'
      let bytes
      if(existsSync(archive))bytes=await readFile(archive)
      else{
        const res=await fetch(pkg.resolved,{signal:AbortSignal.timeout(120000)})
        if(!res.ok)throw Error('Windows 音色组件下载失败 HTTP '+res.status)
        bytes=Buffer.from(await res.arrayBuffer())
      }
      if('sha512-'+createHash('sha512').update(bytes).digest('base64')!==pkg.integrity)throw Error('Windows 音色组件校验失败')
      await writeFile(archive,bytes)
      const folder=join(dest,'node_modules',name)
      await mkdir(folder,{recursive:true})
      execFileSync('tar',['-xzf',archive,'--strip-components','1','-C',folder])
      continue
    }
    await cp(join('node_modules',name),join(dest,'node_modules',name),{recursive:true})
  }
}
