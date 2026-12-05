const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cafeBrowser', Object.freeze({
  printPage: () => ipcRenderer.invoke('browser:print-page'),
  printDocument: () => ipcRenderer.invoke('browser:print-document'),
  openScanner: () => ipcRenderer.invoke('browser:scanner-open'),
  getUpdateState: () => ipcRenderer.invoke('browser:update-state'),
  checkForUpdates: () => ipcRenderer.invoke('browser:update-check'),
  downloadUpdate: () => ipcRenderer.invoke('browser:update-download'),
  installUpdate: () => ipcRenderer.invoke('browser:update-install'),
  clearSiteData: () => ipcRenderer.invoke('browser:site-data-clear'),
  listSitePermissions: () => ipcRenderer.invoke('browser:site-permissions-list'),
  getSitePermissionPolicy: () => ipcRenderer.invoke('browser:site-permission-policy-read'),
  setSitePermissionPolicy: policy => ipcRenderer.invoke('browser:site-permission-policy-write', policy),
  revokeSitePermission: (origin, permission) => ipcRenderer.invoke('browser:site-permission-revoke', String(origin), String(permission)),
  resetSitePermissions: () => ipcRenderer.invoke('browser:site-permissions-reset'),
  readDiagnostics: () => ipcRenderer.invoke('browser:diagnostics-read'),
  clearDiagnostics: () => ipcRenderer.invoke('browser:diagnostics-clear'),
  listProfiles: () => ipcRenderer.invoke('browser:profiles-list'),
  readSecureProfileData: () => ipcRenderer.invoke('browser:secure-data-read'),
  writeSecureProfileData: (data) => ipcRenderer.invoke('browser:secure-data-write', data),
  createProfile: (name) => ipcRenderer.invoke('browser:profiles-create', String(name)),
  switchProfile: (id) => ipcRenderer.invoke('browser:profiles-switch', String(id)),
  createTab: (id, isPrivate = false) => ipcRenderer.invoke('browser:tab-create', String(id), Boolean(isPrivate)),
  activateTab: (id) => ipcRenderer.invoke('browser:tab-activate', String(id)),
  detachTab: (id) => ipcRenderer.invoke('browser:tab-detach', String(id)),
  closeTab: (id) => ipcRenderer.invoke('browser:tab-close', String(id)),
  navigate: (url, id) => ipcRenderer.invoke('browser:navigate', url, String(id)),
  goBack: (id) => ipcRenderer.invoke('browser:back', String(id)),
  goForward: (id) => ipcRenderer.invoke('browser:forward', String(id)),
  reload: (id) => ipcRenderer.invoke('browser:reload', String(id)),
  showBrowser: (visible, id) => ipcRenderer.invoke('browser:show', Boolean(visible), id === undefined ? undefined : String(id)),
  openDownload: (id) => ipcRenderer.invoke('browser:download-open', String(id)),
  cancelDownload: (id) => ipcRenderer.invoke('browser:download-cancel', String(id)),
  pauseDownload: (id) => ipcRenderer.invoke('browser:download-pause', String(id)),
  resumeDownload: (id) => ipcRenderer.invoke('browser:download-resume', String(id)),
  revealDownload: (savedPath) => ipcRenderer.invoke('browser:download-reveal', String(savedPath))
}));

ipcRenderer.on('browser:history', (_event, item) => {
  window.dispatchEvent(new CustomEvent('karsabt-history', { detail: item }));
});

ipcRenderer.on('browser:download', (_event, item) => {
  window.dispatchEvent(new CustomEvent('karsabt-download', { detail: item }));
});

ipcRenderer.on('browser:update-state', (_event, state) => { window.dispatchEvent(new CustomEvent('karsabt-update-state', { detail: state })); });
