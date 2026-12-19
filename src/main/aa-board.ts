import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { join } from 'node:path'
import { reading, type Reading } from '../shared/aa-index.ts'

// Optional private research notes, outside the app bundle, backups and public source.
export async function localReading(path=join(__dirname,'../work/aa-reading.json')):Promise<Reading|null>{
  try{
    const handle=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
    try{
      const stat=await handle.stat()
      if(!stat.isFile()||stat.size>32768)return null
      const buf=Buffer.alloc(32769)
      const {bytesRead}=await handle.read(buf)
      if(bytesRead>32768)return null
      return reading(JSON.parse(buf.subarray(0,bytesRead).toString('utf8')))
    }finally{await handle.close()}
  }catch{return null}
}
