import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'

if(process.platform==='win32'){
  execFileSync(resolve('node_modules/electron/dist/electron.exe'),[resolve('dist-win')],{stdio:'inherit'})
}else{
  process.argv.push('--local','--open')
  await import('./package.mjs')
}
