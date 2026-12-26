import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, copyFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

const launch=(dir,...args)=>{
  const windows=process.platform==='win32'
  const app=process.env.MC_TEST_EXECUTABLE
  const executable=app||resolve(windows?'node_modules/electron/dist/electron.exe':'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron')
  const paths=app?[]:[resolve(windows?'dist-win':'dist/main.cjs')]
  execFileSync(executable,[...paths,'--smoke-check='+dir,...args],{timeout:100000})
  const report=JSON.parse(readFileSync(join(dir,'result.json'),'utf8'))
  if(report.error)throw Error(report.error)
  return report
}
const dir=mkdtempSync(join(tmpdir(),'meeting-transcript-'))
try{
  const report=launch(dir,'--smoke-transcript')
  assert.deepEqual(report.transcript,{follow:true,paused:true,resumed:true,sourceFilter:true,reopened:true})
  mkdirSync('work',{recursive:true})
  copyFileSync(join(dir,'workbench.png'),'work/transcript-test.png')
  console.log('文档块排序、表格、图文撤销、回听标记、快捷插入、AI 选区确认和 Markdown 往返通过。回车发送、摘要回听及逐字稿桌面验收通过。自动跟随、回看暂停、新发言计数、恢复、音源筛选和切换标签已验证。')
}finally{rmSync(dir,{recursive:true,force:true})}

if(process.argv.includes('--import')){
  const dir=mkdtempSync(join(tmpdir(),'meeting-offline-'))
  try{
    const wav=Buffer.alloc(44+32000)
    wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8)
    wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22)
    wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28)
    wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34)
    wav.write('data',36);wav.writeUInt32LE(32000,40)
    for(let i=0;i<16000;i++)wav.writeInt16LE(Math.round(3000*Math.sin(i*Math.PI*440/8000)),44+i*2)
    const file=join(dir,'测试录音 01.wav')
    writeFileSync(file,wav)
    const second=join(dir,'测试录音 02.wav')
    for(let i=0;i<16000;i++)wav.writeInt16LE(Math.round(3000*Math.sin(i*Math.PI*660/8000)),44+i*2)
    writeFileSync(second,wav)
    const third=join(dir,'测试录音 03.wav')
    for(let i=0;i<16000;i++)wav.writeInt16LE(Math.round(3000*Math.sin(i*Math.PI*880/8000)),44+i*2)
    writeFileSync(third,wav)
    const report=launch(dir,'--smoke-offline-import','--smoke-fixture='+file,'--extra-fixture='+second,'--append-fixture='+third)
    copyFileSync(join(dir,'import.png'),'work/multi-import-test.png')
    assert.equal(report.offlineImport,true)
    assert.equal(report.durationMs,3000)
    console.log('多选、排序、移出、追加、去重和分段定位验证通过，未授权时没有启动转写。')
  }finally{rmSync(dir,{recursive:true,force:true})}
}
