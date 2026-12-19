import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, mkdirSync, copyFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

const dir=mkdtempSync(join(tmpdir(),'meeting-transcript-'))
try{
  const windows=process.platform==='win32'
  execFileSync(resolve(windows?'node_modules/electron/dist/electron.exe':'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
    [resolve(windows?'dist-win':'dist/main.cjs'),'--smoke-check='+dir,'--smoke-transcript'],{timeout:65000})
  const report=JSON.parse(readFileSync(join(dir,'result.json'),'utf8'))
  if(report.error)throw Error(report.error)
  assert.deepEqual(report.transcript,{follow:true,paused:true,resumed:true,sourceFilter:true,reopened:true})
  mkdirSync('work',{recursive:true})
  copyFileSync(join(dir,'workbench.png'),'work/transcript-test.png')
  console.log('逐字稿桌面验收通过。自动跟随、回看暂停、新发言计数、恢复、音源筛选和切换标签已验证。')
}finally{rmSync(dir,{recursive:true,force:true})}
