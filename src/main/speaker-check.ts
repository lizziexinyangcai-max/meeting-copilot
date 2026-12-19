import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { WebContents } from 'electron'
import type { Store } from './database.ts'
import type { SpeakerJobs } from './speaker-jobs.ts'
import { commitChunk, msOf } from './audio.ts'
import { speakerLabels } from '../shared/speakers.ts'

// Only run inside the isolated Electron smoke test. No account, microphone or ASR call.
export async function checkLocalVoices(web:WebContents,store:Store,id:string,dir:string,audio:string,jobs:SpeakerJobs){
  if(store.audio(id).length||store.segments(id).length)throw Error('音色验收需要空白会议。')
  let frame=0
  const labels=()=>[...speakerLabels(store.segments(id)).values()]
  for(let i=0;i<14;i++){
    const pcm=(await readFile(join(dir,i+'.wav'))).subarray(44)
    const chunk={meetingId:id,source:'mic' as const,startFrame:frame,frames:pcm.length/2}
    await commitChunk(audio,chunk,pcm)
    store.addAudio(chunk)
    const startMs=msOf(frame)
    frame+=chunk.frames
    // First three clips share one bogus ID, then use changing and absent IDs.
    store.appendLiveSegment(id,'voice:test',{id:'clip-'+i,source:'mic',startMs,endMs:msOf(frame),
      raw:'公开测试片段 '+(i+1),confidence:null,corrected:null,starred:false,
      speaker:i%4===3?undefined:{id:i<3?'1':String(i),groupStartMs:i<3?0:startMs,local:'pending'}})
    await jobs.refresh(id)
    if(i===6)jobs.forget(id)
  }
  const live=labels()
  store.update(id,{durationMs:msOf(frame),status:'review'})
  // Drop all auto labels to exercise the history path on an unlabelled transcript.
  store.db.prepare("UPDATE segments SET data=json_remove(data,'$.speaker') WHERE meeting_id=?").run(id)
  web.send('meeting-copilot:event',{kind:'changed',meetingId:id})
  const ui=await web.executeJavaScript(`(async()=>{
    let clicked=false
    for(let i=0;i<240;i++){
      const button=[...document.querySelectorAll('button')].find(b=>b.textContent.includes('按音色重新区分'))
      if(!clicked&&button){button.click();clicked=true}
      const rows=[...document.querySelectorAll('.transcript-scroll .speaker-label')].map(el=>el.innerText)
      if(clicked&&button&&!button.disabled&&rows.length===14)return rows
      await new Promise(r=>setTimeout(r,50))
    }
    throw Error('未完成历史会议音色复核。')
  })()`)
  return {live,rebuilt:labels(),ui}
}
