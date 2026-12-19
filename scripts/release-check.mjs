import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'

const read=name=>readFileSync(name,'utf8')
const pkg=JSON.parse(read('package.json'))
const lock=JSON.parse(read('package-lock.json'))
const tag='v'+pkg.version
assert.match(pkg.version,/^\d+\.\d+\.\d+$/)
assert.equal(pkg.version,lock.version)
assert.equal(pkg.version,lock.packages[''].version)
assert.equal(pkg.license,'Apache-2.0')
assert.equal(pkg.license,lock.packages[''].license)
assert(read('LICENSE').includes('Apache License')&&read('NOTICE').includes('ArtificialWatch'))
assert.equal(read('CHANGELOG.md').match(/^## \[([^\]]+)\]/m)?.[1],pkg.version,'请先更新 CHANGELOG.md 的首个版本')
if(process.env.GITHUB_REF_TYPE==='tag')assert.equal(process.env.GITHUB_REF_NAME,tag,'标签和 package.json 不一致')
const manifest=read('scripts/public-files.txt').trim().split(/\r?\n/)
const tracked=execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean).sort()
assert.deepEqual(tracked,manifest,'Git 文件必须逐项匹配发布清单')
for(const file of manifest.filter(f=>f.endsWith('.md'))){
  for(const [,href] of read(file).matchAll(/\]\(([^)]+)\)/g)){
    if(/^(https?:|#)/.test(href))continue
    assert(manifest.includes(href.split('#')[0]),file+' 缺少链接目标 '+href)
  }
}
for(const [,link] of read('docs/index.html').matchAll(/(?:href|src)="([^"]+)"/g)){
  if(link.startsWith('https://github.com/'))continue
  if(link.startsWith('#'))assert(read('docs/index.html').includes('id="'+link.slice(1)+'"'),link)
  else assert(manifest.includes((link.startsWith('../')?link.slice(3):'docs/'+link).split('#')[0]),link)
}
console.log(tag,'版本号、许可声明、变更记录、文档链接与 Git 文件清单一致。')
