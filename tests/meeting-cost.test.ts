import test from 'node:test'
import assert from 'node:assert/strict'
import { buildBoard, reading, expired } from '../src/shared/aa-index.ts'
import { localReading } from '../src/main/aa-board.ts'
import { portalUrl, providers, presetFor } from '../src/shared/provider-catalog.ts'
import { doubaoConcurrent } from '../src/shared/provider-presets.ts'
import { audio, texts, standardUsage, quote, plans, yuan } from '../src/shared/meeting-cost.ts'

test('每个云模型都有对应价目和来源，组合只选已有模型',()=>{
  const rows=[...texts,...audio]
  for(const p of providers)for(const model of p.models){
    assert.equal(rows.filter(r=>r.model===model.id&&r.provider===p.id).length,1)
    assert.ok(portalUrl(p.id,'pricing').startsWith('https://'))
  }
  assert.throws(()=>portalUrl('__proto__','pricing'))
  assert.throws(()=>portalUrl('aa','billing'))
  for(const p of plans){
    assert.ok(presetFor('llm',p.llm.baseUrl).models.some(m=>m.id===p.chat))
    assert.ok(quote(p,standardUsage).total!>0)
  }
})
test('一小时分项按调用、汇率、声道、任务覆盖与时段计算',()=>{
  const [daily,ds,global]=plans
  const u=standardUsage
  assert.equal(yuan(quote(daily,u).total),'¥1.14')
  assert.equal(yuan(quote(ds,u).total),'¥2.33')
  assert.equal(yuan(quote(ds,{...u,offPeak:true,tracks:2}).total),'¥2.67')
  assert.equal(yuan(quote(global,{...u,exchange:8}).asr),'¥1.44')
  assert.equal(quote(ds,u,{documents:daily.llm}).minutes,0.0184)
  assert.equal(quote(ds,{...u,calls:0,questions:0,minutes:false}).total,1)
  assert.equal(quote(ds,{...u,tracks:0,calls:0,questions:0,minutes:false}).total,0)
  assert.equal(yuan(0.001),'< ¥0.01')
})
test('包月、自定义地址和未知任务价格均不作免费处理',()=>{
  const p=plans[0]
  assert.equal(quote({...p,asr:{...p.asr,model:doubaoConcurrent}},standardUsage).total,undefined)
  const custom={...p.llm,baseUrl:'https://example.org/v1'}
  assert.equal(quote({...p,llm:custom},standardUsage).total,undefined)
  assert.equal(quote(p,standardUsage,{analysis:custom}).total,undefined)
})
const page=(n:number,version=5.1)=>Response.json({intelligence_index_version:version,
  pagination:{page:n,total_pages:2,has_more:n===1},data:[{id:String(n),name:'test'+n,model_creator:{name:'test'},
    evaluations:{artificial_analysis_intelligence_index:n}},{id:'x',name:'same score',evaluations:{artificial_analysis_intelligence_index:2}},{evaluations:{}}]})
test('本地榜单可乱序导入，拒绝重复页、缺页与不一致的页数',async()=>{
  const first=await page(1).json(),second=await page(2).json()
  assert.equal(buildBoard([second,first]).rows.length,3)
  for(const pages of [[first],[first,first],[second,second],[]])assert.throws(()=>buildBoard(pages))
})
const notes={version:'1.0',checked:'2025-01-01',source:'https://artificialanalysis.ai/leaderboards/models',
  models:[['Test','A','',1],['Test','B','high',2],['Test','B','low',1]]}
test('AA 选摘只对本组排序、保留评测档位并标记过期',()=>{
  const table=reading(notes)
  assert.deepEqual(table.rows.map(r=>r.rank),[1,2,2])
  assert.equal(table.rows[0].name,'B · high')
  assert.ok(expired(table.checked,Date.parse('2025-01-09')))
  assert.ok(!expired(table.checked,Date.parse('2025-01-08')))
  assert.throws(()=>portalUrl('aa','keys'))
})
test('AA 缺少本地数据返回空，拒绝非官方来源、重复模型、错误日期和分数',async()=>{
  assert.equal(await localReading('work/no-aa-file-here.json'),null)
  for(const patch of [{source:'https://artificialanalysis.ai.other.example/articles/test'},{checked:'2025-02-31'},{checked:'2999-01-01'},
    {models:[...notes.models,notes.models[0]]},{models:[...notes.models,['Test','C','',101]]}]){
    assert.throws(()=>reading({...notes,...patch}))
  }
})
