const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('car', {
  send: (name, arg) => ipcRenderer.send('command', name, arg),
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s)),
});
