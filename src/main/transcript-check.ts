import type { WebContents } from 'electron'
import type { Store } from './database.ts'

// Called only by the isolated desktop UI test. No microphone or network access.
export async function checkTranscript(web:WebContents,store:Store,id:string){
  const append=(index:number)=>{
    const source=index%2?'mic':'system'
    store.appendLiveSegment(id,'live:'+source+':0',{
      id:'test-'+index,source,startMs:index*10000,endMs:index*10000+8000,
      raw:'测试发言 '+index+'，本轮讨论客户留存率与订单交付周期，需核对统计时间。',corrected:null,
      starred:false,confidence:null,speaker:{id:'1',groupStartMs:0},
    })
  }
  const refresh=()=>web.send('meeting-copilot:event',{kind:'changed',meetingId:id})
  const run=(action:string)=>web.executeJavaScript(`(async()=>{
    const feed=()=>document.querySelector('.transcript-scroll')
    const nearEnd=()=>feed()&&feed().scrollHeight-feed().scrollTop-feed().clientHeight<5
    const jump=()=>document.querySelector('.jump-latest')
    const tab=text=>[...document.querySelectorAll('.right-panel [role=tab]')].find(b=>b.textContent.startsWith(text)).click()
    const until=async(predicate,msg)=>{
      for(let i=0;i<80;i++){
        if(predicate())return
        await new Promise(resolve=>setTimeout(resolve,50))
      }
      throw Error(msg)
    }
    ${action}
  })()`)
  for(let i=0;i<60;i++)append(i)
  refresh()
  const before=await run(`
    await until(()=>feed()?.querySelectorAll('article').length===60&&nearEnd(),'未跟到最新发言')
    if(feed().scrollTop<200)throw Error('测试内容不足')
    feed().scrollTop=130
    await until(jump,'向上回看时没有返回入口')
    return feed().scrollTop
  `)
  append(60)
  refresh()
  await run(`
    await until(()=>jump()?.textContent.includes('1 条新发言'),'新增发言数不正确')
    if(Math.abs(feed().scrollTop-${before})>1)throw Error('阅读旧发言时发生跳转')
    jump().click()
    await until(()=>nearEnd()&&!jump(),'无法返回最新发言')
  `)
  append(61)
  refresh()
  await run(`
    await until(()=>feed()?.querySelectorAll('article').length===62&&nearEnd(),'没有恢复跟随')
    const filter=document.querySelector('[aria-label=按音源筛选]')
    filter.value='mic'
    filter.dispatchEvent(new Event('change',{bubbles:true}))
    await until(()=>feed()?.querySelectorAll('article').length===31&&nearEnd(),'切换音源后未显示最新发言')
  `)
  for(const source of ['system','mic'])web.send('meeting-copilot:event',{
    kind:'activity',meetingId:id,operation:'asr:live:'+source+':0',message:'正在识别',
    delta:source==='mic'?'麦克风临时字幕。'.repeat(12):'其他音轨',
  })
  await run(`
    await until(()=>feed()?.innerText.includes('麦克风临时字幕')&&nearEnd(),'临时字幕未跟随')
    if(feed().innerText.includes('其他音轨'))throw Error('临时字幕混入其他音源')
  `)
  for(const length of [40,4,80]){
    web.send('meeting-copilot:event',{kind:'activity',meetingId:id,operation:'asr:live:mic:0',message:'正在识别',
      delta:'连续字幕'.repeat(length)})
    await run(`await until(()=>feed()?.querySelector('.partial p')?.textContent.length===${length*4}&&nearEnd(),'临时字幕连续变化时未跟随')`)
  }
  await run(`
    feed().scrollTop=0
    await until(jump,'回看状态不正确')
    tab('尽调问题')
    await until(()=>!feed(),'未离开逐字稿')
    tab('实时逐字稿')
    await until(nearEnd,'重新打开逐字稿后未跟随')
  `)
  return {follow:true,paused:true,resumed:true,sourceFilter:true,reopened:true}
}
