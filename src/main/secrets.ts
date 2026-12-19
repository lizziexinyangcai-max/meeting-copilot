import { safeStorage } from 'electron'
import { readFile, writeFile, rename } from 'node:fs/promises'

import type { ProviderKeys } from './provider-keys.ts'
export type StoredKeys = ProviderKeys & Partial<Record<`model:${string}`|'feishu',{url:string;key:string}>>
export class SecretAccessError extends Error {
  constructor(readonly reason: 'file-unavailable'|'keychain-unavailable', message: string) {
    super(message)
  }
}

export class Secrets {
  private pending?:Promise<StoredKeys>
  constructor(private path: string) {}
  read(): Promise<StoredKeys> {
    return this.pending??=this.readEncrypted().finally(()=>{this.pending=undefined})
  }

  private async readEncrypted(): Promise<StoredKeys> {
    let file: Buffer
    try { file = await readFile(this.path) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}
      throw new SecretAccessError('file-unavailable','无法读取本地加密配置。请检查应用资料目录权限。')
    }
    let plaintext: string
    try {
      plaintext = (await safeStorage.decryptStringAsync(file)).result
    } catch { throw new SecretAccessError('keychain-unavailable',process.platform==='win32'?'Windows 无法解密当前配置。请使用保存密钥时的账户。':'macOS 钥匙串暂不可用。请解锁或授权后重试。') }
    try { return JSON.parse(plaintext) }
    catch { throw new SecretAccessError('file-unavailable','本地加密配置无法解析。') }
  }
  async save(keys: StoredKeys) {
    if (!await safeStorage.isAsyncEncryptionAvailable()) throw Error(process.platform==='win32'?'Windows 账户加密不可用，密钥未保存。':'macOS 钥匙串不可用。')
    const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(keys))
    await writeFile(this.path+'.part',encrypted,{mode:0o600})
    await rename(this.path+'.part',this.path)
  }
}
