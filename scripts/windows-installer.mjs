import {execFileSync} from 'node:child_process'
import {existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'

assert.equal(process.platform,'win32')
const {version}=JSON.parse(readFileSync('dist-win/package.json','utf8'))
assert.match(version,/^\d+\.\d+\.\d+$/)
const base='Meeting-Copilot-'+version+'-Windows-x64'
const compiler=join(process.env['ProgramFiles(x86)'],'NSIS','makensis.exe')
const temp=mkdtempSync(resolve('work','setup-'))
try{
  execFileSync('tar.exe',['-xf',resolve('outputs',base+'.zip'),'-C',temp])
  const app=join(temp,'Meeting Copilot')
  const resources=join(app,'resources','app')
  assert(existsSync(join(resources,'THIRD-PARTY-NOTICES.txt')))
  assert(!existsSync(join(resources,'speaker-model.onnx')))
  // Generate an explicit uninstall list. Never recursively delete the install
  // directory or touch the separate user library and encrypted credentials.
  const remove=[]
  function walk(rel){
    for(const item of readdirSync(join(app,rel),{withFileTypes:true})){
      assert(!/[\r\n"$]/.test(item.name)&&!item.isSymbolicLink())
      const path=join(rel,item.name)
      if(item.isDirectory()){
        walk(path)
        remove.push('RMDir "$INSTDIR\\'+path+'"')
      }else remove.push('Delete "$INSTDIR\\'+path+'"')
    }
  }
  walk('')
  writeFileSync(join(temp,'remove.nsh'),'\ufeff'+remove.join('\r\n'))
  const script=readFileSync('scripts/installer.nsi','utf8').replaceAll('@VERSION@',version)
    .replace('@OUTPUT@',resolve('outputs',base+'-Setup.exe'))
  writeFileSync(join(temp,'setup.nsi'),'\ufeff'+script)
  execFileSync(compiler,['/V2','setup.nsi'],{cwd:temp,stdio:'inherit'})
}finally{rmSync(temp,{recursive:true,force:true})}
