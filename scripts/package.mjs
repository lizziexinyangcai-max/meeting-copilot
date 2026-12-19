import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve, join } from 'node:path'
import { homedir, tmpdir } from 'node:os'

const args = process.argv.slice(2)
const {name,productName,version} = JSON.parse(readFileSync('package.json','utf8'))
const probe = args.includes('--probe')
const smoke = args.includes('--smoke')
const local = args.includes('--local')
const directory = local ? join(homedir(),'Applications') : resolve(probe ? 'work/probe-app' : smoke ? 'work/smoke-app' : 'outputs')
const source = resolve('node_modules/electron/dist/Electron.app')
const target = join(directory, probe || smoke || local ? 'Meeting Copilot.app' : 'Meeting Copilot '+version+'.app')
const entry = resolve('dist/main.cjs')

if (process.platform !== 'darwin') throw new Error('请在 macOS 上打包。')

function verify(path) {
  execFileSync('/usr/bin/codesign',['--verify','--deep','--strict',path])
}

function prepare(stage) {
  execFileSync('/usr/bin/ditto',['--noextattr','--norsrc',source,stage])
  const plist = join(stage,'Contents/Info.plist')
  const command = (verb,key,value) => execFileSync('/usr/libexec/PlistBuddy',['-c',verb+' :'+key+' '+value,plist])
  for (const [key,value] of Object.entries({
    CFBundleIdentifier: probe ? 'app.meetingcopilot.audio-probe' : 'app.meetingcopilot.desktop',
    CFBundleName: productName,
    CFBundleDisplayName: productName,
    CFBundleShortVersionString: version,
    CFBundleVersion: version,
    LSApplicationCategoryType: 'public.app-category.productivity',
    LSMinimumSystemVersion: '15.0',
  })) {
    try { command('Set',key,value) } catch { command('Add',key,'string '+value) }
  }
  for (const [key,value] of Object.entries({
    NSMicrophoneUsageDescription: 'Meeting Copilot 需要麦克风权限来录制您主动开启的会议。',
    NSAudioCaptureUsageDescription: 'Meeting Copilot 需要系统音频权限来录制线上会议的远端声音。',
  })) {
    try { execFileSync('/usr/libexec/PlistBuddy',['-c','Delete :'+key,plist],{stdio:'ignore'}) } catch {}
    command('Add',key,'string '+value)
  }

  const dest = join(stage,'Contents/Resources/app')
  for(const file of ['LICENSE','LICENSES.chromium.html']){
    cpSync(resolve('node_modules/electron/dist',file),join(stage,'Contents/Resources',file==='LICENSE'?'Electron.LICENSE':file))
  }
  if (probe) {
    cpSync('scripts/audio-probe',dest,{recursive:true})
    cpSync('public/recorder.js',join(dest,'recorder.js'))
  } else if (local) {
    mkdirSync(dest)
    cpSync('scripts/desktop-launcher.cjs',join(dest,'launcher.cjs'))
    writeFileSync(join(dest,'package.json'),JSON.stringify({name,productName,version,main:'launcher.cjs'}))
    writeFileSync(join(dest,'launcher.json'),JSON.stringify({entry}))
  } else {
    cpSync('dist',dest,{recursive:true})
  }
  execFileSync(process.execPath,['scripts/native.mjs'],{stdio:'inherit'})
  cpSync('work/meeting-audio',join(stage,'Contents/MacOS/meeting-audio'))
  execFileSync('/usr/bin/xattr',['-cr',stage])
  execFileSync('/usr/bin/codesign',['--force','--deep','--sign','-',stage])
  verify(stage)
}

if (local && existsSync(target)) {
  verify(target)
  const config = join(target,'Contents/Resources/app/launcher.json')
  if (!existsSync(config) || JSON.parse(readFileSync(config,'utf8')).entry !== entry) {
    throw new Error('固定启动器指向其他项目位置。请将旧启动器改名后，再运行 npm start。')
  }
  console.log('复用固定启动器',target)
} else {
  mkdirSync(directory,{recursive:true})
  const staging = mkdtempSync(join(tmpdir(),'meeting-copilot-'))
  try {
    const stage = join(staging,'Meeting Copilot.app')
    prepare(stage)
    if (local) {
      const install = mkdtempSync(join(directory,'.meeting-copilot-'))
      try {
        const candidate = join(install,'Meeting Copilot.app')
        execFileSync('/usr/bin/ditto',['--noextattr','--norsrc',stage,candidate])
        verify(candidate)
        renameSync(candidate,target)
      } finally {
        rmSync(install,{recursive:true,force:true})
      }
    } else {
      rmSync(target,{recursive:true,force:true})
      execFileSync('/usr/bin/ditto',['--noextattr','--norsrc',stage,target])
      if (args.includes('--dmg')) {
        const folder=join(staging,'Volume')
        mkdirSync(folder)
        renameSync(stage,join(folder,'Meeting Copilot.app'))
        execFileSync('/bin/ln',['-s','/Applications',join(folder,'Applications')])
        const image=join(directory,'Meeting-Copilot-'+version+'-macOS-'+process.arch+'.dmg')
        execFileSync('/usr/bin/hdiutil',['create','-ov','-quiet','-format','UDZO','-volname','Meeting Copilot','-srcfolder',folder,image])
        execFileSync('/usr/bin/hdiutil',['verify','-quiet',image])
        console.log(image)
      } else if (!probe && !smoke && !args.includes('--open')) {
        const zip = join(directory,'Meeting-Copilot-'+version+'-macOS-'+process.arch+'.zip')
        rmSync(zip,{force:true})
        execFileSync('/usr/bin/ditto',['-c','-k','--keepParent',stage,zip])
        console.log(zip)
      }
    }
    console.log(target)
  } finally {
    rmSync(staging,{recursive:true,force:true})
  }
}

if (args.includes('--open')) {
  const probeArgs = ['--args',resolve('work/audio-probe-results')]
  if (args.includes('--auto')) probeArgs.push('--probe-auto')
  if (args.includes('--native')) probeArgs.push('--probe-native')
  execFileSync('/usr/bin/open',['-n',target,...(probe ? probeArgs : [])])
}
