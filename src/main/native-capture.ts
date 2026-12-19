import { execFile, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import type { Source } from '../shared/types.ts'

interface NativeEvent {
  kind: 'ready' | 'ack' | 'pcm' | 'stream' | 'level' | 'error'
  source?: Source
  frame?: number
  level?: number
  base64?: string
  command?: string
  message?: string
}

export async function nativeDevices(binary: string) {
  const {stdout} = await promisify(execFile)(binary,['--devices'],{timeout:5000})
  return JSON.parse(stdout).devices as {id:string;name:string}[]
}

export class NativeCapture {
  private child: ReturnType<typeof spawn> | null = null
  private waiting = new Map<string,{resolve:()=>void;reject:(error:Error)=>void}>()
  private stopped = false
  constructor(
    private binary: string,
    private onEvent: (event: NativeEvent) => void,
    private onFailure: (message: string) => void,
  ) {}

  async start(mode: 'system' | 'both', device: string, streaming: boolean) {
    const ready = this.wait('ready',45000)
    const child = spawn(this.binary,[mode,device,...(streaming?['--live-pcm']:[])],{stdio:['pipe','pipe','ignore']})
    this.child = child
    child.stdin?.on('error',()=>{})
    const failure = (message: string) => {
      const pending = this.waiting.get('ready')
      for (const waiter of this.waiting.values()) waiter.reject(Error(message))
      if (!pending && !this.stopped) this.onFailure(message)
      this.stopped = true
    }
    child.on('error',()=>failure('无法启动原生音频组件。'))
    child.on('close',()=>failure('原生音频进程已退出，已保存的分段仍可回听。'))
    const lines = createInterface({input:child.stdout!})
    lines.on('line',line=>{
      let event: NativeEvent
      try { event = JSON.parse(line) } catch { return }
      if (event.kind==='error') failure(event.message ?? '原生录音失败。')
      else if (event.kind==='ready') this.waiting.get('ready')?.resolve()
      else if (event.kind==='ack' && event.command) this.waiting.get(event.command)?.resolve()
      else this.onEvent(event)
    })
    try { await ready } catch (err) { this.kill(); throw err }
  }

  command(command: 'resume' | 'pause' | 'stop') {
    if (command==='stop') this.stopped = true
    if (!this.child?.stdin?.writable) throw Error('原生音频进程已结束。')
    const done = this.wait(command,4000)
    this.child.stdin.write(command+'\n')
    if (command==='stop') this.child.stdin.end()
    return done
  }

  kill() { this.stopped = true; this.child?.kill() }

  private wait(key: string, timeout: number) {
    return new Promise<void>((resolve,reject)=>{
      const clear = () => { clearTimeout(timer); this.waiting.delete(key) }
      const timer = setTimeout(()=>{ clear(); reject(Error('等待音频权限或设备响应超时，请检查 macOS 提示后重试。')) },timeout)
      this.waiting.set(key,{resolve:()=>{clear();resolve()},reject:error=>{clear();reject(error)}})
    })
  }
}
