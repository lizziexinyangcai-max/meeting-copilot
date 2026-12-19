import { cp, mkdir, mkdtemp, rm, chmod, rename } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'

const directory=await mkdtemp(join(tmpdir(),'meeting-copilot-web-package-'))
const bundle=join(directory,'Meeting Copilot Web')
const output=resolve('outputs/Meeting-Copilot-Web-macOS.zip')
try{
  await mkdir('outputs',{recursive:true})
  await cp('dist-web',bundle,{recursive:true})
  const launcher=join(bundle,'启动 Meeting Copilot 网页版.command')
  await cp('scripts/start-web.command',launcher)
  await chmod(launcher,0o755)
  await cp('WEB.md',join(bundle,'使用说明.md'))
  const candidate=output+'.part'
  await rm(candidate,{force:true})
  execFileSync('/usr/bin/ditto',['-c','-k','--keepParent',bundle,candidate])
  await rename(candidate,output)
  console.log(output)
}finally {await rm(directory,{recursive:true,force:true})}
