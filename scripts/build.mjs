import { build } from 'esbuild'
import { writeNotices } from './notices.mjs'
import { stageSpeakerModel } from './speaker-model.mjs'
import { build as vite } from 'vite'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const windows=process.platform==='win32'||process.argv.includes('--win')
const out=windows?'dist-win':'dist'
const staging = await mkdtemp(join(tmpdir(),'meeting-copilot-build-'))
const require = createRequire(import.meta.url)
try {
  if(!windows)await mkdir('work/swift-cache',{recursive:true})
  const results = await Promise.allSettled([
    build({entryPoints:{main:'src/main/index.ts',preload:'src/preload/preload.ts','document-parser':'src/main/document-parser.ts',
      'speaker-voice':'src/main/speaker-voice.ts'},outdir:staging,bundle:true,
      platform:'node',format:'cjs',external:['electron','sherpa-onnx-node'],outExtension:{'.js':'.cjs'},target:'node24'}),
    !windows&&promisify(execFile)('/usr/bin/xcrun',['swiftc','-O','-target',(process.arch==='arm64'?'arm64':'x86_64')+'-apple-macos15.0','-module-cache-path','work/swift-cache',
      'native/DocumentText.swift','-o',join(staging,'document-text')]),
    vite({base:'./',build:{outDir:join(staging,'ui'),emptyOutDir:true}}),
  ])
  for (const result of results) if (result.status==='rejected') throw result.reason
  if(!process.argv.includes('--public'))await stageSpeakerModel(staging,windows)
  await writeNotices(staging)
  const aec='@ai-ecoverse/wasm-webrtc-audio-processing'
  const aecRoot=dirname(require.resolve(aec+'/package.json'))
  await cp(require.resolve(aec+'/webrtc-audio-processing.wasm'),join(staging,'webrtc-audio-processing.wasm'))
  await cp(join(aecRoot,'LICENSE'),join(staging,'webrtc-audio-processing.LICENSE'))
  await cp(join(aecRoot,'THIRD-PARTY-NOTICES.md'),join(staging,'webrtc-audio-processing.NOTICES.md'))
  const {name,productName,version} = JSON.parse(await readFile('package.json','utf8'))
  for(const file of ['LICENSE','NOTICE'])await cp(file,join(staging,file))
  await writeFile(join(staging,'package.json'),JSON.stringify({name,productName,version,license:'Apache-2.0',main:'main.cjs'}))
  await rm(out,{recursive:true,force:true})
  await cp(staging,out,{recursive:true})
} finally {
  await rm(staging,{recursive:true,force:true})
}
