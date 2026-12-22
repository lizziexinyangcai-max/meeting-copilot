import {test} from 'node:test'
import assert from 'node:assert/strict'
import {minutesText,minutesView} from '../src/shared/minutes-view.ts'

test('one earliest playable reference per question, no reference in printed text',()=>{
  const line='## 问题？\n回答[[seg:b]]。\n\n补充[[seg:a]][[seg:a]]\n\n## 下一问？\n内容[[seg:b]]'
  const part={source:'mic' as const,raw:'',corrected:null}
  const view=minutesView(line,{a:{...part,startMs:100},b:{...part,startMs:500}})
  assert.equal(view,'## 问题？\n回答。\n\n补充 [[seg:a]]\n\n## 下一问？\n内容 [[seg:b]]')
  assert.equal(minutesText(line+'[01:00:01][Check:原词]'),'## 问题？\n回答。\n\n补充\n\n## 下一问？\n内容[Check:原词]')
  assert.equal(minutesView(line),minutesText(line))
})
