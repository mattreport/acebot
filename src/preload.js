const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('car', {
  send: (name, arg) => ipcRenderer.send('command', name, arg),
  on: (name, fn) => { if (['state', 'ping', 'sensors', 'step', 'guard'].includes(name)) ipcRenderer.on(name, (_e, v) => fn(v)); },
});
