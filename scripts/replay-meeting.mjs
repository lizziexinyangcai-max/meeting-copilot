import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

if(!process.argv.includes('--send-synthetic-test-to-default-model')){
  throw Error('此测试将合成测试材料发送给默认配置的模型。请显式传入 --send-synthetic-test-to-default-model。')
}
const testDir=mkdtempSync(join(tmpdir(),'meeting-copilot-replay-'))
try {
  const profile=join(testDir,'data')
  mkdirSync(profile,{mode:0o700})
  const keys=join(profile,'provider-secrets.enc')
  copyFileSync(join(homedir(),'Library/Application Support/Meeting Copilot/provider-secrets.enc'),keys)
  chmodSync(keys,0o600)
  execFileSync('/usr/bin/open',['-n','-W','-a',join(homedir(),'Applications/Meeting Copilot.app'),
    '--args','--smoke-check='+testDir,'--smoke-replay='+resolve('tests/fixtures/meeting-replay.json')],{timeout:120000,stdio:'inherit'})
  const result=JSON.parse(readFileSync(join(testDir,'result.json'),'utf8'))
  if(result.error)throw Error(result.error)
  console.log(JSON.stringify(result.replay,null,2))
  if(!result.replay?.briefItems||result.replay.versions<2||!result.replay.evidence.total||
    result.replay.evidence.valid!==result.replay.evidence.total||result.replay.exactDuplicateRate>0)process.exitCode=1
} finally {rmSync(testDir,{recursive:true,force:true})}
