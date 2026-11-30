const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cafeBrowser', Object.freeze({
  navigate: (url) => ipcRenderer.invoke('browser:navigate', url),
  goBack: () => ipcRenderer.invoke('browser:back'),
  goForward: () => ipcRenderer.invoke('browser:forward'),
  reload: () => ipcRenderer.invoke('browser:reload'),
  showBrowser: (visible) => ipcRenderer.invoke('browser:show', Boolean(visible))
}));
