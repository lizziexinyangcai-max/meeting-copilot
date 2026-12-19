import { contextBridge, ipcRenderer } from 'electron'
import type { AppEvent, Commands, DesktopApi } from '../shared/types.ts'
const api: DesktopApi = {
  platform:process.platform,
  invoke: (command, ...args) => ipcRenderer.invoke('meeting-copilot:invoke',command,args),
  subscribe: listener => {
    const handler = (_: Electron.IpcRendererEvent, value: AppEvent) => listener(value)
    ipcRenderer.on('meeting-copilot:event',handler)
    return ()=>ipcRenderer.removeListener('meeting-copilot:event',handler)
  },
}
contextBridge.exposeInMainWorld('copilot',api)
