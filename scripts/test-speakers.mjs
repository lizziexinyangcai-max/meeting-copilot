import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

const samples=[
  ['fangjun-sr-1.wav','33c24061180224d2350143ee19e3af031446995c676bd25996325d34bb20a4d5'],
  ['leijun-sr-1.wav','160a3d9bf5dd5038da8191b4430e1f3f751461613ae9489401b6b35a61b488ad'],
  ['liudehua-sr-1.wav','f39ebb7357d537009a9b7e59a6c9c0199f2204fcffb3c2d9d829a6961813eca1'],
  ['fangjun-sr-2.wav','c9209ff0cc83cb3c30b3efb376cec6df93f33ceb0f3c1a8eb28fced7a8d08409'],
  ['leijun-sr-2.wav','37a759c036f2520d143708dfe46d45901b38a0a6e621b52d6f1aef2c000d7fe0'],
  ['liudehua-sr-2.wav','0f0afddb99d381a23c899f464864f692dc21190cebbd4edf4ff695e10a107c9c'],
  ['fangjun-sr-3.wav','5a5f2fc98cb95cde4e457c31349dcbd5cf7ec2567528aac11487aa3884795bd8'],
  ['fangjun-test-sr-1.wav','9175e523081bf6a630ce72a55b05f92148eaafaf58cbbbe743686cd81c50848e'],
  ['leijun-test-sr-1.wav','36cda04ee4d10e38095de73b77c99e8e7c54347232967a9cde4cf54f7d496bab'],
  ['liudehua-test-sr-1.wav','a855706ad8e8253e341e3f65892c66d7dfb4bdc83675bcf38b863f2f8d167553'],
  ['fangjun-test-sr-2.wav','c55912144a28817a67d5eac806e5952ffcd29b82db3925f46d33df4c5f038907'],
  ['leijun-test-sr-2.wav','84b85e7413b5348303a95bd78813e4d669b4dc70fa5a99990b9860ca6fda91e8'],
  ['liudehua-test-sr-2.wav','2c9ba09e7fe9deca8bea0b67776c39665cad3a1036e7a8d3407d1e45e2ede23a'],
  ['leijun-test-sr-3.wav','ef026f55e457780fc066b0f5d22d944e102690b2d77c7c0536e8d84f55a034a8'],
]
const url='https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/'
assert.ok(existsSync('dist/speaker-model.onnx'),'先运行 npm run setup:speakers 安装本机模型。')
const dir=mkdtempSync(join(tmpdir(),'meeting-voices-'))
try{
  for(const [i,[name,checksum]] of samples.entries()){
    const cache=join('work/speaker-eval',name)
    const data=existsSync(cache)?readFileSync(cache):Buffer.from(await (await fetch(url+name,{signal:AbortSignal.timeout(30000)})).arrayBuffer())
    assert.equal(createHash('sha256').update(data).digest('hex'),checksum)
    writeFileSync(join(dir,i+'.wav'),data)
  }
  execFileSync(resolve('node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
    [resolve('dist/main.cjs'),'--smoke-check='+dir,'--smoke-local-voices'],{timeout:65000})
  const report=JSON.parse(readFileSync(join(dir,'result.json'),'utf8'))
  if(report.error)throw Error(report.error)
  const expected=samples.map(([name])=>'发言人 '+(['fangjun','leijun','liudehua'].indexOf(name.split('-')[0])+1))
  for(const key of ['live','rebuilt','ui'])assert.deepEqual(report.voices[key],expected,key)
  console.log('桌面音色验收通过。3 位说话人、14 段公开录音，增量处理、重建与界面编号一致。')
}finally{rmSync(dir,{recursive:true,force:true})}
