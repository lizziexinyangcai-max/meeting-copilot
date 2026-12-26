import { windowsTranscode } from './windows-media.ts'
import { open, copyFile, mkdir, rename, rm, writeFile, lstat, readdir, readFile } from 'node:fs/promises'
import { join, basename, relative, isAbsolute, sep } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { DatabaseSync } from 'node:sqlite'
import { currentSchema, type Store } from './database.ts'
import { chunkPath, CHUNK_FRAMES, commitChunk, diskCheck, msOf, RATE, totalFrames, wavData } from './audio.ts'

async function fileDigest(path:string){
  const hash=createHash('sha256')
  for await(const chunk of createReadStream(path))hash.update(chunk)
  return hash.digest('hex')
}

// A copied original alone is not proof of a successful import. Confirm that
// every decoded chunk is present too, including the last partial chunk.
async function alreadyImported(store:Store,root:string,id:string,source:string,folder:string,
  file:Awaited<ReturnType<typeof open>>,wav:{bytes:number;offset:number}){
  const parts=store.audio(id,'import')
  const length=Math.ceil(wav.bytes/(2*CHUNK_FRAMES))
  if(parts.length<length)return false
  const size=(await lstat(source)).size
  let hash:string|undefined,matched=false
  for(const entry of await readdir(folder,{withFileTypes:true}).catch(()=>[])){
    if(!entry.isFile())continue
    const original=join(folder,entry.name)
    if((await lstat(original)).size!==size)continue
    hash??=await fileDigest(source)
    if(await fileDigest(original)===hash){matched=true;break}
  }
  if(!matched)return false
  const buffer=Buffer.alloc(CHUNK_FRAMES*2)
  candidate:for(let i=0;i+length<=parts.length;i++){
    // A new file can begin immediately after a full two-second chunk.
    // Compare complete decoded chunks even for a duplicate in the middle.
    for(let n=0;n<length;n++){
      const chunk=parts[i+n],offset=n*CHUNK_FRAMES*2
      const size=Math.min(buffer.length,wav.bytes-offset)
      if(chunk.frames*2!==size||chunk.startFrame!==parts[i].startFrame+n*CHUNK_FRAMES)continue candidate
      const saved=await readFile(chunkPath(root,chunk)).catch(()=>null)
      if(!saved||saved.length!==size+44)continue candidate
      const {bytesRead}=await file.read(buffer,0,size,wav.offset+offset)
      if(bytesRead!==size||!saved.subarray(44).equals(buffer.subarray(0,size)))continue candidate
    }
    return true
  }
  return false
}

export async function importAudio(store: Store, dataRoot: string, audioRoot: string, id: string, sourcePath: string) {
  const meeting = store.get(id)
  await diskCheck(dataRoot)
  const temp = join(dataRoot,'import-'+randomUUID()+'.wav')
  const base = Math.max(totalFrames(store.audio(id)),Math.round(meeting.durationMs*RATE/1000))
  const folder = join(audioRoot,id,'originals')
  const saved = join(folder,randomUUID().slice(0,8)+'-'+basename(sourcePath))
  let file: Awaited<ReturnType<typeof open>> | undefined
  let frames = 0
  try {
    if(process.platform==='win32'){
      file=await open(sourcePath,'r')
      try{wavData(file.fd)}catch{
        await file.close()
        file=undefined
        await windowsTranscode(sourcePath,temp)
      }
    }else{
      try { await promisify(execFile)('/usr/bin/afconvert',['-f','WAVE','-d','LEI16@16000','-c','1',sourcePath,temp],{timeout:300000}) }
      catch { throw Error('无法读取此音频。请选择有效的 WAV、MP3 或 M4A 文件。') }
    }
    file ??= await open(temp,'r')
    const wav = wavData(file.fd)
    if ((await file.stat()).size < wav.offset+wav.bytes) throw Error('导入音频不完整。')
    if(await alreadyImported(store,audioRoot,id,sourcePath,folder,file,wav))return 'duplicate' as const
    await mkdir(folder,{recursive:true,mode:0o700})
    await copyFile(sourcePath,saved)
    store.db.prepare('INSERT OR REPLACE INTO recording_parts(meeting_id,first,frames,name) VALUES(?,?,?,?)')
      .run(id,base,wav.bytes/2,basename(sourcePath))
    await (async () => {
      while (frames < wav.bytes/2) {
        const count = Math.min(CHUNK_FRAMES,wav.bytes/2-frames)
        const pcm = Buffer.alloc(count*2)
        const {bytesRead} = await file!.read(pcm,0,pcm.length,wav.offset+frames*2)
        if (bytesRead !== pcm.length) throw Error('导入音频不完整。')
        if (frames % (CHUNK_FRAMES*60) === 0) await diskCheck(dataRoot)
        const chunk = {meetingId:id,source:'import' as const,startFrame:base+frames,frames:count}
        await commitChunk(audioRoot,chunk,pcm)
        store.addAudio(chunk)
        frames += count
      }
    })()
    store.warning(id,'')
    store.update(id,{durationMs:msOf(base+frames),status:'review'})
    return true as const
  } catch (error) {
    if (!frames) {
      await rm(saved,{force:true}).catch(()=>{})
      store.db.prepare('DELETE FROM recording_parts WHERE meeting_id=? AND first=?').run(id,base)
    }
    if (frames) {
      store.update(id,{durationMs:msOf(base+frames),status:'review'})
      store.warning(id,'导入中断，已写入的音频片段仍可回听。')
    }
    throw error
  } finally {
    await file?.close()
    await rm(temp,{force:true})
  }
}

const dbName = 'meetings.sqlite'
const marker = 'meeting-copilot-backup.json'
export function clearImportedFolderAccess(db:DatabaseSync){
  if(Number(db.prepare('PRAGMA user_version').get()?.user_version)<3)return
  db.exec('PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; BEGIN; DELETE FROM knowledge_folders; DELETE FROM material_scopes; COMMIT;')
}
async function copyTree(from: string, to: string) {
  const status = await lstat(from)
  if (status.isDirectory()) {
    await mkdir(to,{recursive:true,mode:0o700})
    for (const child of await readdir(from)) await copyTree(join(from,child),join(to,child))
  } else if (status.isFile()) await copyFile(from,to)
  else throw Error('备份包含不支持的文件类型。')
}

function inside(root:string,target:string){
  const rel=relative(root,target)
  return !isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep)
}

export async function createBackup(store: Store, audio: string, destination: string) {
  const name = 'Meeting Copilot Backup '+new Date().toISOString().replaceAll(':','-').slice(0,19)+'-'+randomUUID().slice(0,5)
  const path = join(destination,name)
  if (inside(audio,path)) throw Error('请将备份保存到录音目录之外。')
  await mkdir(path,{mode:0o700})
  try {
    store.db.prepare('VACUUM INTO ?').run(join(path,dbName))
    await copyTree(audio,join(path,'audio'))
    await writeFile(join(path,marker),JSON.stringify({version:1}),{mode:0o600})
  } catch (error) { await rm(path,{recursive:true,force:true}); throw error }
}

export async function stageRestore(source: string, userData: string) {
  if (inside(userData,source)) throw Error('请选择当前应用数据目录之外的备份。')
  const stage = join(userData,'restore-'+randomUUID())
  try {
    await mkdir(stage,{mode:0o700})
    for (const name of [marker,dbName,'audio']) await copyTree(join(source,name),join(stage,name))
    if (JSON.parse(await readFile(join(stage,marker),'utf8')).version !== 1) throw Error('无法识别此备份版本。')
    const db = new DatabaseSync(join(stage,dbName))
    try {
      const check = db.prepare('PRAGMA integrity_check').get()
      const version=Number(db.prepare('PRAGMA user_version').get()?.user_version)
      if (check?.integrity_check !== 'ok' || version < 1 || version > currentSchema
        || !db.prepare("SELECT name FROM sqlite_master WHERE name='meetings' AND type='table'").get()) throw Error('备份数据库不完整或版本不受支持。')
      clearImportedFolderAccess(db)
    } finally { db.close() }
    return stage
  } catch (error) {
    await rm(stage,{recursive:true,force:true})
    throw error
  }
}

export async function activateRestore(userData: string, stage: string) {
  const root = join(userData,'library')
  const previous = join(userData,'library-before-restore-'+new Date().toISOString().replace(/[:.]/g,'-'))
  await rename(root,previous)
  try { await rename(stage,root) }
  catch (error) { await rename(previous,root); throw error }
}
