import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const homeProfile=join(homedir(),'Library/Application Support/Meeting Copilot')
const mode=process.argv[2]

function feishuSettings(){
  const db=new DatabaseSync(join(homeProfile,'library','meetings.sqlite'),{readOnly:true})
  try{
    const row=db.prepare('SELECT data FROM feishu_settings WHERE id=1').get()
    return row?JSON.parse(String(row.data)):{enabled:false}
  }finally{db.close()}
}

function run(mode,settings){
  const testDir=mkdtempSync(join(tmpdir(),'meeting-copilot-integrations-'))
  try {
    const profile=join(testDir,'data')
    mkdirSync(profile,{mode:0o700})
    const keys=join(profile,'provider-secrets.enc')
    copyFileSync(join(homeProfile,'provider-secrets.enc'),keys)
    chmodSync(keys,0o600)
    if(settings)writeFileSync(join(testDir,'feishu-settings.json'),JSON.stringify(settings),{mode:0o600})
    execFileSync('/usr/bin/open',['-n','-W','-a',join(homedir(),'Applications/Meeting Copilot.app'),
      '--args','--smoke-check='+testDir,'--smoke-'+mode],{timeout:180000,stdio:'inherit'})
    const result=JSON.parse(readFileSync(join(testDir,'result.json'),'utf8'))
    if(result.error)throw Error(result.error)
    return result[mode]
  } finally {rmSync(testDir,{recursive:true,force:true})}
}

if(mode==='--send-synthetic-image-to-deepseek'){
  const result=run('vision')
  console.log(JSON.stringify(result,null,2))
  if(!result?.rendered||result.factsVerified!==3)process.exitCode=1
}else if(mode==='--check-feishu-configuration'){
  const settings=feishuSettings()
  console.log(JSON.stringify({enabled:settings.enabled===true,appIdConfigured:!!settings.appId,folderConfigured:!!settings.folder}))
}else if(mode==='--publish-synthetic-minutes-to-configured-feishu-test-folder'){
  const settings=feishuSettings()
  if(!settings.enabled||!settings.appId||!settings.folder)throw Error('飞书尚未配置完整。请在固定版设置中启用并保存专用测试目录与应用凭据。')
  const result=run('feishu',{enabled:true,appId:settings.appId,folder:settings.folder})
  console.log(JSON.stringify(result,null,2))
  if(!result?.directoryRead||!result.bodyVerified||!result.receiptPersisted||!result.noDuplicateDocument)process.exitCode=1
}else{
  throw Error('请指定合成图片验收、飞书配置预检或明确授权在已配置的飞书测试目录发布合成纪要。')
}
