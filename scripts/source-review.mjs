import { lstatSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { createHash } from 'node:crypto'
import { zipSync } from 'fflate'

// Only include individually reviewed files. Never recurse through a developer's data folders.
const manifest='scripts/public-files.txt'
const paths=readFileSync(manifest,'utf8').trim().split(/\r?\n/)
const files=Object.create(null)
// Only these exact captures from a synthetic, isolated library have been reviewed.
const reviewedScreens = new Map([
  // Six approved comic panels supplied for the public website.
  ['docs/images/comic-1.jpg','b6fe41df942a7cf61d9faa533249242f7fb317eb918d4bfa0e8f2063a40a65c9'],
  ['docs/images/comic-2.jpg','d5719327f20240ff3e8b10d4543cafa853615df476fbab1f49c1143cad2002b9'],
  ['docs/images/comic-3.jpg','985e9cb041442bb310c1863f472512fa8d76481fe3922d827ec550700d2146ed'],
  ['docs/images/comic-4.jpg','3d7156c4a956eb74bbcf4ea622af601b87b3917e0a70b3b8dd0bd3c62a3ffc79'],
  ['docs/images/comic-5.jpg','e68d430941b3c53396ac5ae0a68ac857e11538fb66ca6ba5f27b6f94b1997bcf'],
  ['docs/images/comic-6.jpg','d90cf191d7b34855d461d1a1fd906ca1650019b6e6c85f6d7313628be5d8a0ed'],
  ['docs/images/diligence.png','b1cf93e95aaffd15fa4cb36942f4683c9173ccf5f57ed781a47a438880354818'],
  ['docs/images/minutes.png','da0c43c68a5566e181723ad75a5b22e5b389509ce4aaa18ed9d9d3fca169956f'],
  ['docs/images/workspace.png','51c23267a3f077e4eb4c55ad05fb4d192380c09e9975cf2cafc01270ff550bca'],
])
const blocked=[
  /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/,
  /\b(?:sk-|ghp_|github_pat_|AKIA|ASIA|xox[baprs]-)[a-zA-Z0-9_-]{16,}/,
  /(?:token|secret|password|api[_-]?key)["']?\s*[:=]\s*(["'`])[a-zA-Z0-9/_.+=:-]{18,}\1/i,
  /\/(?:Users|home)\/[^/\s]+\//,
  /https?:\/\/[^/\s]+:[^/\s]+@/,
]
function regular(path){
  let current=resolve('.')
  for(const part of path.split('/')){
    current+=sep+part
    if(lstatSync(current).isSymbolicLink())throw Error('不打包符号链接 '+path)
  }
  return lstatSync(current).isFile()
}
if(paths.some((path,i)=>i>0&&paths[i-1]>=path))throw Error('公开清单必须按路径排序且无重复')
if(!paths.includes(manifest))throw Error('缺少源码清单')
if(!paths.includes('LICENSE'))console.warn('尚未选择项目许可证。此包供本地审阅。')
for(const path of paths){
  if(!/^[\w./-]+$/.test(path)||path.split('/').some(s=>!s||s==='.'||s==='..')||!regular(path))throw Error('文件路径无效 '+path)
  if(reviewedScreens.has(path)){
    const bytes=readFileSync(path)
    if(createHash('sha256').update(bytes).digest('hex')!==reviewedScreens.get(path))
      throw Error('公开截图已变更，请重新核对演示资料和隐私信息 '+path)
    files['meeting-copilot/'+path]=bytes
    continue
  }
  if(!/^(?:(?:src|native|tests|scripts)\/[\w./-]+\.(?:ts|tsx|js|cjs|mjs|swift|css|html|command|nsi)|public\/recorder\.js|scripts\/audio-probe\/package\.json|tests\/fixtures\/meeting-replay\.json|scripts\/saxes\.LICENSE|scripts\/public-files\.txt|\.github\/(?:workflows\/(?:checks|installers)\.yml|ISSUE_TEMPLATE\/bug_report\.md|PULL_REQUEST_TEMPLATE\.md)|\.gitignore|\.nvmrc|(?:README(?:\.en)?|CHANGELOG|GUIDE|WINDOWS|WEB|CONTRIBUTING|SECURITY)\.md|docs\/(?:cover\.svg|site\.js|site\.css|index\.html)|NOTICE|LICENSE|package(?:-lock)?\.json|tsconfig\.json|index\.html)$/.test(path))throw Error('未认可的文件类型 '+path)
  const content=readFileSync(path)
  const text=new TextDecoder('utf-8',{fatal:true}).decode(content)
  if(content.includes(0)||blocked.some(pattern=>pattern.test(text)))throw Error('检测到可疑凭据、本机路径或二进制内容，请检查 '+path)
  if(path==='tests/fixtures/meeting-replay.json'&&JSON.parse(text).synthetic!==true)throw Error('仅允许合成测试材料')
  files['meeting-copilot/'+path]=[content,{os:3,attrs:((path.endsWith('.command')?0o100755:0o100644)<<16)>>>0}]
}
if(process.argv.includes('--zip')){
  mkdirSync('outputs',{recursive:true})
  writeFileSync('outputs/Meeting-Copilot-source-review.zip',zipSync(files))
}
console.log('已检查 '+Object.keys(files).length+' 个文件。发布前仍需人工审阅源码、测试材料和授权范围。')
