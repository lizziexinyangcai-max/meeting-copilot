const status = document.querySelector('#status')
for (const id of ['mic', 'system', 'both']) {
  document.querySelector('#'+id).onclick = async () => {
    const buttons = document.querySelectorAll('button')
    buttons.forEach(b=>b.disabled=true)
    const ctx = new AudioContext({sampleRate:16000})
    const tracks = new Map()
    const streams = []
    status.textContent = '正在请求权限…'
    try {
      if (id !== 'mic') {
        const stream = await navigator.mediaDevices.getDisplayMedia({audio:true,video:true})
        streams.push(stream)
        tracks.set('system', stream.getAudioTracks()[0])
      }
      if (id !== 'system') {
        const stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,autoGainControl:false,noiseSuppression:false}})
        streams.push(stream)
        tracks.set('mic', stream.getAudioTracks()[0])
      }
      for (const [name, track] of tracks) {
        if (!track || track.readyState !== 'live') throw Error(name + ' 音轨未启动，请检查系统权限。')
      }
      await ctx.audioWorklet.addModule('recorder.js')
      const recorder = new AudioWorkletNode(ctx,'pcm-recorder',{numberOfInputs:2,numberOfOutputs:1,processorOptions:{sources:[...tracks.keys()]}})
      for(const [name,track] of tracks) ctx.createMediaStreamSource(new MediaStream([track])).connect(recorder,0,name==='mic'?0:1)
      const mute = ctx.createGain()
      mute.gain.value=0
      recorder.connect(mute).connect(ctx.destination)
      const samples = new Map([...tracks.keys()].map(source=>[source,[]]))
      recorder.port.onmessage = ({data}) => {
        for(const [source,pcm] of Object.entries(data.tracks ?? {})) samples.get(source).push(pcm)
      }
      await ctx.resume()
      recorder.port.postMessage({command:'resume'})
      if (id !== 'mic') playProbeTone()
      status.textContent = '录制中，持续 5 秒…'
      await new Promise(resolve=>setTimeout(resolve,5000))
      await new Promise(resolve=>{
        recorder.port.addEventListener('message',function flushed({data}) {
          if(data.ack!=='stop') return
          recorder.port.removeEventListener('message',flushed)
          resolve()
        })
        recorder.port.postMessage({command:'stop'})
      })
      const lines = []
      for (const [source,chunks] of samples) {
        const pcm = new Int16Array(chunks.reduce((total,chunk)=>total+chunk.length,0))
        let i=0,peak=0,energy=0
        for (const chunk of chunks) for(const sample of chunk) {pcm[i++]=sample;peak=Math.max(peak,Math.abs(sample));energy+=sample**2}
        const metrics = {samples:pcm.length,seconds:pcm.length/16000,peak,rms:Math.sqrt(energy/Math.max(1,pcm.length)),device:tracks.get(source).getSettings().deviceId ? 'selected' : 'default'}
        report(id+'-'+source,metrics,pcm.buffer)
        lines.push(source + '  ' + JSON.stringify(metrics))
      }
      status.textContent = lines.join('\n')
    } catch (e) {
      status.textContent = String(e)
      report(id+'-error',{message:String(e)})
    } finally {
      streams.forEach(stream=>stream.getTracks().forEach(track=>track.stop()))
      await ctx.close()
      buttons.forEach(b=>b.disabled=false)
    }
  }
}
