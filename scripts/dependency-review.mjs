import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const packages=JSON.parse(readFileSync('package-lock.json','utf8')).packages
const dependencies=Object.entries(packages).filter(([path,pkg])=>path&&(!pkg.dev||path==='node_modules/electron'))
const cells=value=>String(value).replace(/[|\r\n]/g,' ')
const rows=dependencies.map(([path,pkg])=>{
  const name=path.split('node_modules/').at(-1)
  const kind=name==='electron'?'桌面运行时':pkg.optional?'可选依赖':packages[''].dependencies[name]?'直接依赖':'间接依赖'
  return '| '+[name,pkg.version,pkg.license||'待核查',kind].map(cells).join(' | ')+' |'
}).sort()
mkdirSync('outputs',{recursive:true})
writeFileSync('outputs/dependency-review.md',[
  '# Meeting Copilot 依赖审阅清单','',
  '根据 package-lock.json 生成，收录运行依赖、跨平台可选依赖及 Electron。表中为软件包声明的许可。','',
  '## 还需要单独核查','',
  '- [ ] 新增源码和文档的发布权。项目采用 Apache-2.0，第三方内容见 NOTICE。',
  '- [ ] Electron、Chromium、WebRTC、ONNX Runtime 及原生组件随附声明和二进制再分发条件。',
  '- [ ] CAM++ 权重与第三方测试音频的授权范围。审阅包不包含这些文件。',
  '- [ ] 安装包内的第三方许可全文及声明。此清单只用于审阅。','',
  '| 包名 | 版本 | 声明的许可 | 类型 |','| --- | --- | --- | --- |',...rows,'',
].join('\n'))
console.log('依赖审阅清单已生成，共 '+rows.length+' 项。')
