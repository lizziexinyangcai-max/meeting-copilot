const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('report', (...args)=>ipcRenderer.send('probe', ...args))

contextBridge.exposeInMainWorld('playProbeTone', ()=>ipcRenderer.send('probe-tone'))
