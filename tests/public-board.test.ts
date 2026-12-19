import test, {type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setImmediate as tick} from 'node:timers/promises'
import {publicBoard} from '../src/main/public-board.ts'
import {boardFeed,awCredit,awLicence,fromWatch,percentileRows,validateSnapshot} from '../src/shared/aw-index.ts'
import {bundledIndex} from '../src/shared/aw-snapshot.ts'
import {portalUrl} from '../src/shared/provider-catalog.ts'

const hour=3_600_000,seed=validateSnapshot(bundledIndex)
const start=Date.parse(seed.generatedAt)+hour
const fixture=(date=start)=>({
  name:'ArtificialWatch Bench Index',url:awCredit,license:awLicence,generatedAt:new Date(date).toISOString(),
  sources:[{id:'aa',url:portalUrl('aa','guide'),scale:'intelligence index',asOf:new Date(date-1).toISOString()}],
  models:seed.models.map(([name,vendor,percentile])=>({name,vendor,scores:{aa:{percentile,raw:'DO_NOT_EXPORT'}}})),
})
async function working(t:TestContext){
  const dir=await mkdtemp(join(tmpdir(),'board-check-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return dir
}

test('公开快照仅收录 AA 百分位，保留 0、并列和原始名次',()=>{
  assert.equal(portalUrl('aw','source'),awCredit)
  assert.equal(portalUrl('aw','guide'),awLicence)
  assert.throws(()=>portalUrl('aw','keys'))
  const data=fixture()
  data.models[1].scores.aa.percentile=100
  data.models[0].scores.aa.percentile=100
  data.models.at(-1)!.scores.aa.percentile=0
  const snapshot=fromWatch({...data,models:[...data.models,{scores:{aa:null}}]})
  assert.equal(snapshot.models.length,seed.models.length)
  assert.equal(snapshot.models.at(-1)![2],0)
  assert.deepEqual(percentileRows(snapshot).slice(0,3).map(r=>r.rank),[1,1,3])
  assert(!JSON.stringify(snapshot).includes('DO_NOT_EXPORT'))
})
test('授权、来源、字段或范围变化时拒绝覆盖现有榜单',()=>{
  const data=fixture()
  for(const patch of [{license:''},{url:'https://example.org'},{sources:[]},{generatedAt:'invalid'},
    {models:[...data.models,data.models[0]]}])assert.throws(()=>fromWatch({...data,...patch}))
  for(const invalid of [-1,101,NaN]){
    data.models[0].scores.aa.percentile=invalid
    assert.throws(()=>fromWatch(data))
  }
})
test('首次离线可读，更新请求不带私密信息，并发只更新一次，重启沿用本地缓存',async t=>{
  const dir=await working(t)
  let calls=0
  const options={now:()=>start,request:async(url:string,init:RequestInit)=>{
    calls++
    assert.equal(url,boardFeed)
    assert.equal(init.method,'GET')
    assert.equal(init.credentials,'omit')
    assert.equal(init.redirect,'error')
    assert.equal(init.body,undefined)
    assert.deepEqual(init.headers,{Accept:'application/json'})
    return Response.json(fixture())
  }}
  const board=publicBoard(dir,options)
  t.after(board.close)
  assert.deepEqual((await board.get('cache')).snapshot,seed)
  assert.equal(calls,0)
  const results=await Promise.all([board.get('check'),board.get('refresh')])
  assert(results.every(r=>r.status==='updated'))
  assert.equal(calls,1)
  const file=join(dir,'aw-percentiles.json')
  assert(!(await readFile(file,'utf8')).includes('DO_NOT_EXPORT'))
  const next=publicBoard(dir,options)
  t.after(next.close)
  assert.equal((await next.get('check')).status,'cached')
  assert.equal(calls,1)
  await writeFile(file,'{')
  const damaged=publicBoard(dir,options)
  t.after(damaged.close)
  assert.equal((await damaged.get('cache')).status,'bundled')
})
test('自动检查保持一天间隔，录音忙时顺延，关闭后停止',async t=>{
  const dir=await working(t)
  t.mock.timers.enable({apis:['setInterval']})
  let calls=0,now=start,busy=false
  const board=publicBoard(dir,{now:()=>now,busy:()=>busy,request:async()=>{
    calls++;return Response.json(fixture(now))
  }})
  t.after(board.close)
  const advance=async(n:number)=>{now+=hour*n;t.mock.timers.tick(hour*n);await tick()}
  await board.get('check')
  await advance(23)
  assert.equal(calls,1)
  busy=true
  await advance(1)
  assert.equal(calls,1)
  assert.equal((await board.get('refresh')).status,'busy')
  busy=false
  await advance(1)
  assert.equal(calls,2)
  assert.equal((await board.get('check')).checkedAt,now)
  board.close()
  await advance(25)
  assert.equal(calls,2)
})
test('断网、回退、超大响应、授权变化和残缺数据保留最后成功版本，失败退避一小时',async t=>{
  const dir=await working(t)
  let now=start,calls=0
  const responses=[()=>Response.json(fixture()),()=>{throw Error('offline')},()=>Response.json(fixture(start-1)),
    ()=>new Response('x'.repeat(2000001)),()=>Response.json({...fixture(),license:'changed'}),
    ()=>Response.json({...fixture(),models:fixture().models.slice(0,5)}),()=>Response.json(fixture(now))]
  const board=publicBoard(dir,{now:()=>now,request:async()=>responses[calls++]()})
  t.after(board.close)
  const initial=await board.get('check')
  now+=25*hour
  for(let i=1;i<=5;i++){
    const result=await board.get('check')
    assert.equal(result.status,'offline')
    assert.deepEqual(result.snapshot,initial.snapshot)
    assert.equal(result.checkedAt,start)
    await board.get('check')
    assert.equal(calls,i+1)
    now+=hour
  }
  assert.equal((await board.get('check')).checkedAt,now)
})
