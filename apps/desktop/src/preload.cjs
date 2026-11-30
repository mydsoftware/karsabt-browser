const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cafeBrowser', Object.freeze({
  createTab: (id) => ipcRenderer.invoke('browser:tab-create', String(id)),
  activateTab: (id) => ipcRenderer.invoke('browser:tab-activate', String(id)),
  closeTab: (id) => ipcRenderer.invoke('browser:tab-close', String(id)),
  navigate: (url, id) => ipcRenderer.invoke('browser:navigate', url, String(id)),
  goBack: (id) => ipcRenderer.invoke('browser:back', String(id)),
  goForward: (id) => ipcRenderer.invoke('browser:forward', String(id)),
  reload: (id) => ipcRenderer.invoke('browser:reload', String(id)),
  showBrowser: (visible, id) => ipcRenderer.invoke('browser:show', Boolean(visible), id === undefined ? undefined : String(id))
}));
