import { app, systemPreferences } from 'electron'
import { constants } from 'node:fs'
import { access, readFile, statfs } from 'node:fs/promises'
import { join } from 'node:path'
import type { Access, DeviceCheck } from '../shared/readiness.ts'

function mediaStatus(kind:'microphone'|'screen'):Access{
  try{return systemPreferences.getMediaAccessStatus(kind)}catch{return 'unknown'}
}
export async function checkDevice(audio:string,binary:string|null,voiceModel:boolean):Promise<DeviceCheck>{
  const [writable,available,audioHelper,version]=await Promise.all([
    access(audio,constants.W_OK|constants.X_OK).then(()=>true,()=>false),
    statfs(audio).then(stat=>stat.bavail*stat.bsize,()=>null),
    binary?access(binary,constants.X_OK).then(()=>true,()=>false):process.platform==='win32',
    readFile(join(__dirname,'package.json'),'utf8').then(text=>JSON.parse(text).version).catch(()=>app.getVersion()),
  ])
  return {version,platform:process.platform,system:process.getSystemVersion(),runtime:process.versions.electron,arch:process.arch,
    mic:mediaStatus('microphone'),screen:process.platform==='win32'?'unknown':mediaStatus('screen'),audioHelper,voiceModel,writable,available}
}
