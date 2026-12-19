import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, mkdirSync, copyFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import assert from 'node:assert/strict'

const dir=mkdtempSync(join(tmpdir(),'meeting-setup-'))
try{
  const args=['--smoke-check='+dir,'--smoke-setup']
  if(process.argv.includes('--worklet'))args.push('--smoke-worklet')
  if(process.argv.includes('--aa-live'))args.push('--smoke-aa-live')
  if(process.argv.includes('--public-only'))args.push('--smoke-public-only')
  if(process.argv.includes('--public-live'))args.push('--smoke-public-live')
  if(process.env.MC_TEST_EXECUTABLE){
    execFileSync(resolve(process.env.MC_TEST_EXECUTABLE),args,{timeout:80000})
  }else if(process.argv.includes('--installed')){
    const app=join(homedir(),'Applications/Meeting Copilot.app')
    const config=JSON.parse(readFileSync(join(app,'Contents/Resources/app/launcher.json'),'utf8'))
    assert.equal(config.entry,resolve('dist/main.cjs'),'启动器指向其他目录')
    execFileSync('/usr/bin/codesign',['--verify','--deep','--strict',app])
    execFileSync('/usr/bin/open',['-n','-W','-a',app,'--args',...args],{timeout:55000})
  }else if(process.platform==='win32'){
    const packaged=process.argv.includes('--packaged')
    execFileSync(resolve(packaged?'work/win-test/Meeting Copilot/Meeting Copilot.exe':'node_modules/electron/dist/electron.exe'),
      packaged?args:[resolve('dist-win'),...args],{timeout:55000})
  }else execFileSync(resolve('node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
    [resolve('dist/main.cjs'),...args],{timeout:55000})
  const report=JSON.parse(readFileSync(join(dir,'result.json'),'utf8'))
  if(report.error)throw Error(report.error)
  assert.deepEqual(report.setup,{guided:true,local:true,narrow:true,report:true})
  mkdirSync('work',{recursive:true})
  if(process.argv.includes('--aa-live'))console.log('AA 官网状态',readFileSync(join(dir,'aa-status.txt'),'utf8'))
  if(process.argv.includes('--public-live')){
    const file=JSON.parse(readFileSync(join(dir,'data','aw-percentiles.json'),'utf8'))
    assert(file.checkedAt>0&&file.snapshot.models.length>=5&&!JSON.stringify(file).includes('"raw"'))
    console.log('公开榜单联网验收通过',file.snapshot.generatedAt,file.snapshot.models.length)
  }
  copyFileSync(join(dir,'aa.png'),process.argv.includes('--public-only')?'work/public-test.png':'work/aa-test.png')
  copyFileSync(join(dir,'plans.png'),'work/plans-test.png')
  copyFileSync(join(dir,'providers.png'),'work/providers-test.png')
  copyFileSync(join(dir,'setup.png'),'work/setup-test.png')
  if(process.argv.includes('--worklet'))console.log('Electron 双轨合成信号通过 AudioWorklet、IPC、回声处理及本机存储。')
  console.log('首次使用验收通过。会前检查、设置往返、敏感会议、三条创建路径、窄窗口和诊断预览。')
}finally{rmSync(dir,{recursive:true,force:true})}
