import test from 'node:test'
import assert from 'node:assert/strict'
import { supportReport, storageStatus, serviceState, type DeviceCheck } from '../src/shared/readiness.ts'
import { defaults } from '../src/main/database.ts'

const device:DeviceCheck={version:'1.2.0',system:'15.6',runtime:'45.6.1',arch:'arm64',mic:'denied',screen:'not-determined',
  audioHelper:true,voiceModel:false,writable:true,available:2345678901}
test('诊断只使用固定字段，未知版本和路径不能进入报告',()=>{
  const extra={...device,title:'机密尽调',path:'/private/data',baseUrl:'https://private.invalid',version:'invalid-build',arch:'custom-cpu',token:'private'}
  const report=supportReport(extra)
  assert.doesNotMatch(report,/机密|private|invalid|custom|2345678901/)
  assert.match(report,/denied/)
  assert.equal(report.split('\n').length,8)
})
test('诊断区分不可写、未知、空间不足和录音空间偏少',()=>{
  assert.equal(storageStatus({...device,writable:false}),'无法写入')
  assert.equal(storageStatus({...device,available:null}),'空间未知')
  assert.equal(storageStatus({...device,available:63*1024**2}),'空间不足')
  assert.equal(storageStatus({...device,available:64*1024**2}),'空间偏少')
  assert.equal(storageStatus(device),'可用')
})
test('已保存的文件密钥只用于导入，不代表实时转写已配置或连接成功',()=>{
  const saved={...defaults,hasAsrFileKey:true}
  assert.equal(serviceState(saved,'asr','mic'),'未配置')
  assert.equal(serviceState(saved,'asr','import'),'已存文件密钥')
  assert.equal(serviceState({...saved,credentialAccess:'keychain-unavailable'},'asr','import'),'无法读取配置')
  const local={...defaults,llm:{...defaults.llm,baseUrl:'http://localhost:1234'}}
  assert.equal(serviceState(local,'llm','both'),'本机地址')
  assert.equal(serviceState({...local,llm:{...local.llm,baseUrl:'http://localhost.example.org'}},'llm','both'),'未配置')
})
