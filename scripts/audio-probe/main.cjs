const { app, BrowserWindow, session, desktopCapturer, ipcMain } = require('electron')
const { mkdirSync, writeFileSync } = require('node:fs')
const { createInterface } = require('node:readline')
const { join, dirname } = require('node:path')
const { spawn } = require('node:child_process')
const path = process.argv.find(arg => arg.endsWith('audio-probe-results'))
const auto = process.argv.includes('--probe-auto')
const native = process.argv.includes('--probe-native')
const results = {}
app.whenReady().then(() => {
  mkdirSync(path, {recursive:true})
  writeFileSync(join(path,'startup.json'),JSON.stringify({electron:process.versions.electron,auto}))
  const win = new BrowserWindow({width:640,height:380,webPreferences:{preload:join(__dirname,'preload.cjs')}})
  session.defaultSession.setDisplayMediaRequestHandler(async (_, callback) => {
    try {
      const [source] = await desktopCapturer.getSources({types:['screen'],thumbnailSize:{width:0,height:0}})
      callback(source ? {video:source,audio:'loopback'} : {})
    } catch { callback({}) }
  })
  const playTone = () => {
    const rate = 16000, frames = rate*5
    const tone = Buffer.alloc(44+frames*2)
    tone.write('RIFF'); tone.writeUInt32LE(36+frames*2,4); tone.write('WAVEfmt ',8)
    tone.writeUInt32LE(16,16); tone.writeUInt16LE(1,20); tone.writeUInt16LE(1,22)
    tone.writeUInt32LE(rate,24); tone.writeUInt32LE(rate*2,28); tone.writeUInt16LE(2,32)
    tone.writeUInt16LE(16,34); tone.write('data',36); tone.writeUInt32LE(frames*2,40)
    for (let i=0;i<frames;i++) tone.writeInt16LE(Math.round(2500*Math.sin(i*2*Math.PI*523.25/rate)),44+i*2)
    const file = join(path,'controlled-tone.wav')
    writeFileSync(file,tone)
    const player = spawn('/usr/bin/afplay',[file])
    player.on('exit', code=>writeFileSync(join(path,'tone-result.json'),JSON.stringify({code})))
  }
  ipcMain.on('probe-tone', () => { if (auto) playTone() })
  const save = (name, report, pcm) => {
    results[name] = report
    if (pcm) {
      const audio = Buffer.from(pcm), header = Buffer.alloc(44)
      header.write('RIFF'); header.writeUInt32LE(36+audio.length,4); header.write('WAVEfmt ',8)
      header.writeUInt32LE(16,16); header.writeUInt16LE(1,20); header.writeUInt16LE(1,22)
      header.writeUInt32LE(16000,24); header.writeUInt32LE(32000,28); header.writeUInt16LE(2,32)
      header.writeUInt16LE(16,34); header.write('data',36); header.writeUInt32LE(audio.length,40)
      writeFileSync(join(path,name+'.wav'), Buffer.concat([header,audio]))
    }
    writeFileSync(join(path,'report.json'),JSON.stringify(results,null,2))
  }
  ipcMain.on('probe', (_, ...args) => save(...args))
  win.loadFile(join(__dirname,'index.html'))
  if(native) win.webContents.once('did-finish-load',async () => {
    for(const mode of ['system','both']) {
      await new Promise(resolve=>{
        const buffers={mic:[],system:[]}
        const child = spawn(join(dirname(process.execPath),'meeting-audio'),[mode,''],{stdio:['pipe','pipe','pipe']})
        const timeout = setTimeout(()=>{save('native-'+mode+'-timeout',{message:'等待权限或音频设备超时'});child.kill()},26000)
        child.on('error',error=>save('native-'+mode+'-error',{message:error.message}))
        child.stderr.on('data',data=>writeFileSync(join(path,'native-'+mode+'-stderr.txt'),data))
        createInterface({input:child.stdout}).on('line',line=>{
          const event = JSON.parse(line)
          if(event.kind==='ready'){child.stdin.write('resume\n');playTone();setTimeout(()=>child.stdin.end('stop\n'),5300)}
          if(event.kind==='pcm') buffers[event.source].push({frame:event.frame,data:Buffer.from(event.base64,'base64')})
          if(event.kind==='error') save('native-'+mode+'-error',event)
        })
        child.on('close',code=>{
          clearTimeout(timeout)
          for(const [source,parts] of Object.entries(buffers)){
            if(!parts.length) continue
            const frames=Math.max(...parts.map(part=>part.frame+part.data.length/2))
            const pcm=Buffer.alloc(frames*2)
            parts.forEach(part=>part.data.copy(pcm,part.frame*2))
            let peak=0,sum=0
            for(let i=0;i<pcm.length;i+=2){const x=pcm.readInt16LE(i);peak=Math.max(peak,Math.abs(x));sum+=x*x}
            save('native-'+mode+'-'+source,{segments:parts.length,seconds:frames/16000,peak,rms:Math.sqrt(sum/frames),firstFrame:parts[0].frame,code},pcm)
          }
          resolve()
        })
      })
    }
  })
  if (auto && !native) win.webContents.once('did-finish-load',async () => {
    for (const mode of ['system','mic','both']) {
      const {x,y} = await win.webContents.executeJavaScript(`(() => {const b=document.getElementById('${mode}').getBoundingClientRect();return{x:b.x+b.width/2,y:b.y+b.height/2}})()`)
      const point = {x:Math.round(x),y:Math.round(y),button:'left',clickCount:1}
      win.webContents.sendInputEvent({type:'mouseDown',...point})
      win.webContents.sendInputEvent({type:'mouseUp',...point})
      for (let t=0; t<80; t++) {
        if (results[mode+'-error'] || (mode==='both' ? results['both-system']&&results['both-mic'] : results[mode+'-'+mode])) break
        await new Promise(resolve=>setTimeout(resolve,250))
      }
    }
  })
})
app.on('window-all-closed',()=>app.quit())
