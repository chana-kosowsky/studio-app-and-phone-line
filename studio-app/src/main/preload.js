// The only bridge between the screens and the file system. Keep it small.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('studio', {
  load: () => ipcRenderer.invoke('data:load'),
  save: (data) => ipcRenderer.invoke('data:save', data),
  saveSync: (data) => ipcRenderer.sendSync('data:saveSync', data),
  preRestoreCopy: (data, label) => ipcRenderer.invoke('data:preRestoreCopy', data, label),
  // password (optional): the file is written encrypted (USB backup); pwDate: when it was chosen.
  // purpose: 'usbBackup' | 'lineList' (written in the log).
  saveFileAs: (defaultName, text, password, pwDate, purpose) => ipcRenderer.invoke('file:saveAs', { defaultName, text, password, pwDate, purpose }),
  openFile: () => ipcRenderer.invoke('file:open'),
  decryptBackup: (text, password) => ipcRenderer.invoke('file:decrypt', { text, password }),
  // Closing the window: the app asks first, the page answers 'wait' (still saving),
  // true (close) or false (stay open).
  onCloseRequest: (callback) => ipcRenderer.on('app:closing', () => callback()),
  // The log (src/main/app-log.js): a line from the page, an error in the main process, and saving it all.
  log: (level, kind, detail) => ipcRenderer.send('log:write', level, kind, detail),
  onMainError: (callback) => ipcRenderer.on('app:error', () => callback()),
  saveLogAs: (defaultName) => ipcRenderer.invoke('log:saveAs', defaultName),
  answerClose: (close) => ipcRenderer.send('app:closeAnswer', close === 'wait' ? 'wait' : close === true),
});
