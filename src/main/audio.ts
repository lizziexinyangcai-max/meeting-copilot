import { closeSync, createReadStream, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs'
import { mkdir, open, readFile, readdir, rename, rm, statfs } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable, pipeline } from 'node:stream'
import { promisify } from 'node:util'
import { createWriteStream } from 'node:fs'
import type { Source } from '../shared/types.ts'
import type { AudioChunk, Store } from './database.ts'

export const RATE = 16000
export const CHUNK_FRAMES = RATE * 2
export const msOf = (frame: number) => Math.round(frame * 1000 / RATE)
export const audioSources = ['mic','system','import'] as const
export const safeId = (value: string) => /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(value)
export const isSource = (input: string): input is Source => audioSources.some(source=>source === input)
export const chunkPath = (root: string, chunk: AudioChunk) =>
  join(root,chunk.meetingId,chunk.source,`${chunk.startFrame}-${chunk.frames}.wav`)

// A previous version appended the same recording again when the user retried
// with the file picker. Keep the playable audio intact and skip only a proven copy.
export async function distinctImports(root:string,parts:AudioChunk[],signal:AbortSignal){
  const half=parts.length/2
  if(!half||!Number.isInteger(half))return parts
  const originals=await readdir(join(root,parts[0].meetingId,'originals')).catch(()=>[])
  if(originals.length!==2)return parts
  const offset=parts[half].startFrame-parts[0].startFrame
  for(let i=0;i<half;i++){
    const a=parts[i],b=parts[i+half]
    if(a.frames!==b.frames||a.startFrame+offset!==b.startFrame)return parts
  }
  for(let i=0;i<half;i++){
    signal.throwIfAborted()
    const [left,right]=await Promise.all([parts[i],parts[i+half]].map(part=>readFile(chunkPath(root,part))))
    if(left.length!==44+parts[i].frames*2||!left.equals(right))return parts
  }
  return parts.slice(0,half)
}

export function wavHeader(pcmLength: number) {
  if (!Number.isInteger(pcmLength) || pcmLength < 0 || pcmLength > 0xffff_ffdb) throw Error('WAV 文件超出大小限制。')
  const header = Buffer.alloc(44)
  header.write('RIFF',0); header.writeUInt32LE(36+pcmLength,4)
  header.write('WAVEfmt ',8); header.writeUInt32LE(16,16)
  header.writeUInt16LE(1,20); header.writeUInt16LE(1,22)
  header.writeUInt32LE(RATE,24); header.writeUInt32LE(RATE*2,28)
  header.writeUInt16LE(2,32); header.writeUInt16LE(16,34)
  header.write('data',36); header.writeUInt32LE(pcmLength,40)
  return header
}

export async function diskCheck(path: string) {
  const space = await statfs(path)
  if (space.bavail * space.bsize < 64 * 1024 * 1024) throw Error('可用空间不足 64 MB，录音已停止并保留已保存分段。')
}

export async function commitChunk(root: string, chunk: AudioChunk, pcm: Buffer) {
  const folder = join(root,chunk.meetingId,chunk.source)
  await mkdir(folder,{recursive:true,mode:0o700})
  const path = chunkPath(root,chunk)
  const temp = path+'.part'
  try {
    const file = await open(temp,'w',0o600)
    try {
      await file.writeFile(Buffer.concat([wavHeader(pcm.length),pcm]))
      await file.sync()
    } finally { await file.close() }
    await rename(temp,path)
    // Win32 cannot open a directory as a regular file for fsync. The WAV was synced above.
    if(process.platform!=='win32'){
      const dir=await open(folder,'r')
      try { await dir.sync() } finally { await dir.close() }
    }
  } catch (err) {
    await rm(temp,{force:true}).catch(()=>{})
    throw err
  }
}

export function recoverAudio(root: string, store: Store) {
  for (const meeting of store.list()) {
    let end = meeting.durationMs
    let recovered = false
    const indexed = new Set(store.audio(meeting.id).map(c=>`${c.source}/${c.startFrame}-${c.frames}`))
    for (const source of audioSources) {
      const folder = join(root,meeting.id,source)
      for (const name of existsSync(folder) ? readdirSync(folder) : []) {
        const match = /^(\d+)-(\d+)\.wav$/.exec(name)
        if (!match) continue
        const startFrame = Number(match[1]), frames = Number(match[2])
        if (!Number.isSafeInteger(startFrame) || !Number.isSafeInteger(frames) || frames <= 0) continue
        if (indexed.has(`${source}/${startFrame}-${frames}`)) continue
        const path = join(folder,name)
        if (statSync(path).size !== 44+frames*2) continue
        const fd = openSync(path,'r')
        const header = Buffer.alloc(44)
        try { readSync(fd,header,0,44,0) } finally { closeSync(fd) }
        if (!header.equals(wavHeader(frames*2))) continue
        store.addAudio({meetingId:meeting.id,source,startFrame,frames})
        end = Math.max(end,msOf(startFrame+frames))
        recovered = true
      }
    }
    if (recovered || ['recording','paused','processing'].includes(meeting.status)) {
      store.update(meeting.id,{durationMs:end,status:end ? 'review' : 'failed'})
      store.warning(meeting.id,'上次进程在录音或处理期间退出。已恢复完整的本地录音分段，可以重新转写。')
    }
  }
}

export function chunksWav(root: string, chunks: AudioChunk[], first = chunks[0].startFrame, end = totalFrames(chunks)) {
  const pcm = Buffer.alloc((end-first)*2)
  for (const chunk of chunks) {
    const start = Math.max(first,chunk.startFrame)
    const stop = Math.min(end,chunk.startFrame+chunk.frames)
    if (start >= stop) continue
    const data = readFileSync(chunkPath(root,chunk))
    data.copy(pcm,(start-first)*2,44+(start-chunk.startFrame)*2,44+(stop-chunk.startFrame)*2)
  }
  return {wav:Buffer.concat([wavHeader(pcm.length),pcm]),pcm,first,end}
}

const silence = Buffer.alloc(65536)
async function* zeros(count: number) {
  for (let left=count; left>0; left-=silence.length) yield silence.subarray(0,Math.min(left,silence.length))
}

export async function* wavRange(root: string, chunks: AudioChunk[], frames: number, from: number, to: number) {
  const header = wavHeader(frames*2)
  if (from < 44) yield header.subarray(from,Math.min(to+1,44))
  const last = to-44
  let cursor = Math.max(0,from-44)
  for (const chunk of chunks) {
    const offset = chunk.startFrame*2
    const end = offset+chunk.frames*2-1
    if (end < cursor) continue
    if (offset > last) break
    if (offset > cursor) yield* zeros(offset-cursor)
    const until = Math.min(end,last)
    yield* createReadStream(chunkPath(root,chunk),{start:44+Math.max(cursor-offset,0),end:44+until-offset})
    cursor = until+1
    if (cursor > last) return
  }
  if (last >= cursor) yield* zeros(last-cursor+1)
}

export function parseRange(range: string | null, size: number): [number, number] | null {
  if (!range) return [0,size-1]
  const match = /^bytes=(\d*)-(\d*)$/.exec(range)
  if (!match || (!match[1] && !match[2])) return null
  const start = match[1] ? Number(match[1]) : Math.max(0,size-Number(match[2]))
  const end = match[1] && match[2] ? Math.min(size-1,Number(match[2])) : size-1
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start <= end ? [start,end] : null
}

export const totalFrames = (chunks: AudioChunk[]) => chunks.reduce((max,part)=>Math.max(max,part.startFrame+part.frames),0)

export async function exportTrack(path: string, root: string, chunks: AudioChunk[], frames: number) {
  const temp = path + '.part'
  try {
    await promisify(pipeline)(Readable.from(wavRange(root,chunks,frames,0,43+frames*2)),createWriteStream(temp,{mode:0o600}))
    await rename(temp,path)
  } finally { await rm(temp,{force:true}) }
}

const pcmSubtype=Buffer.from('0100000000001000800000aa00389b71','hex')

export function wavData(fd: number) {
  const header = Buffer.alloc(12)
  if (readSync(fd,header,0,12,0) !== 12 || header.toString('ascii',0,4) !== 'RIFF' || header.toString('ascii',8) !== 'WAVE') throw Error('无法解析转换后的 WAV。')
  const block = Buffer.alloc(8)
  let formatOk = false
  for (let offset=12; offset<1048576; ) {
    if (readSync(fd,block,0,8,offset) !== 8) break
    const kind = block.toString('ascii',0,4), size = block.readUInt32LE(4)
    if (kind === 'fmt ' && size >= 16) {
      const format = Buffer.alloc(Math.min(size,40))
      if(readSync(fd,format,0,format.length,offset+8)!==format.length)break
      const tag=format.readUInt16LE(0)
      const pcm=tag===1||(
        tag===0xfffe&&format.length===40&&format.readUInt16LE(16)>=22&&
        format.readUInt16LE(18)===16&&format.subarray(24,40).equals(pcmSubtype)
      )
      // macOS can write extensible PCM when converting compressed recordings.
      formatOk=pcm&&format.readUInt16LE(2)===1&&format.readUInt32LE(4)===RATE&&
        format.readUInt16LE(12)===2&&format.readUInt16LE(14)===16
    }
    if (kind === 'data' && formatOk && size > 0 && size % 2 === 0) return {offset:offset+8,bytes:size}
    offset += 8+size+size%2
  }
  throw Error('音频格式不受支持或音频为空。')
}
