import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { unzipSync } from 'fflate'

const files=unzipSync(readFileSync('outputs/Meeting-Copilot-source-review.zip'))
const list=readFileSync('scripts/public-files.txt','utf8').trim().split(/\r?\n/)
assert.deepEqual(Object.keys(files).sort(),list.map(file=>'meeting-copilot/'+file),'文件清单必须有序且无重复')
const cwd=mkdtempSync(join(tmpdir(),'meeting-source-test-'))
try{
  for(const path of list){
    assert.ok(/^[\w./-]+$/.test(path)&&path.split('/').every(s=>s&&s!=='.'&&s!=='..'))
    const dest=join(cwd,path)
    const bytes=Buffer.from(files['meeting-copilot/'+path])
    assert.ok(bytes.equals(readFileSync(path)),'源码不一致 '+path)
    mkdirSync(dirname(dest),{recursive:true})
    writeFileSync(dest,bytes,{flag:'wx',mode:path.endsWith('.command')?0o755:0o644})
  }
  const env={...process.env}
  delete env.NODE_PATH
  const run=args=>execFileSync('npm',args,{cwd,env,stdio:'inherit',timeout:480000})
  run(['run','doctor'])
  run(['ci','--prefer-offline','--no-audit','--no-fund'])
  run(['run','check'])
  if(process.argv.includes('--setup')){
    assert(!Object.keys(files).some(p=>p.endsWith('aa-reading.json')))
    run(['run','setup:electron'])
    execFileSync(process.execPath,['scripts/test-setup.mjs'],{cwd,env,stdio:'inherit',timeout:90000})
    console.log('独立源码包的首次设置与离线榜单验收通过。')
  }
  console.log('独立目录验证通过。'+list.length+' 个文件，未复用项目的 node_modules、音色模型或用户资料。')
}finally{rmSync(cwd,{recursive:true,force:true})}
