const { app, BrowserWindow, WebContentsView, ipcMain, session, shell, dialog, safeStorage } = require('electron');
const { randomUUID } = require('node:crypto');
const { autoUpdater } = require('electron-updater');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

let win;
const browserTabs = new Map();
const detachedTabWindows = new Map();
let mainWindowClosing = false;
const activeDownloads = new Map();
const activeDownloadProfiles = new Map();
const downloadSamples = new Map();
const activeDownloadPublishers = new Map();
let activeTabId = null;
let activeProfileId = 'default';
let browserProfiles = [{ id: 'default', name: 'پروفایل اصلی', createdAt: new Date().toISOString() }];
const downloadSessions = new WeakSet();
const privateSessions = new WeakSet();
const privateTabIds = new Set();
let privateSessionPartition = null;
let privateSessionCleanupPromise = null;
let quittingAfterPrivateCleanup = false;
function diagnosticsFile() { return path.join(app.getPath('userData'), 'logs', 'browser-errors.log'); }
function logDiagnostic(eventName, detail = '') {
  try {
    const file = diagnosticsFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file) && fs.statSync(file).size > 512 * 1024) fs.writeFileSync(file, '');
    const safeDetail = String(detail).split(' ').filter(part => !part.startsWith('http://') && !part.startsWith('https://')).join(' ').slice(0, 800);
    fs.appendFileSync(file, `[${new Date().toISOString()}] ${String(eventName).slice(0, 80)} ${safeDetail}\n`, { mode: 0o600 });
  } catch { /* diagnostics must never interrupt browser operation */ }
}
function profilesFile() { return path.join(app.getPath('userData'), 'browser-profiles.json'); }
function loadProfiles() {
  try {
    const saved = JSON.parse(fs.readFileSync(profilesFile(), 'utf8'));
    if (Array.isArray(saved.profiles)) {
      const validProfiles = saved.profiles.filter(p => p && typeof p.id === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(p.id) && typeof p.name === 'string' && p.name.trim().length > 0).slice(0, 20);
      if (validProfiles.some(p => p.id === 'default')) browserProfiles = validProfiles;
    }
    if (browserProfiles.some(p => p.id === saved.activeProfileId)) activeProfileId = saved.activeProfileId;
  } catch { /* initialize a fresh profile registry */ }
}
function saveProfiles() {
  fs.mkdirSync(path.dirname(profilesFile()), { recursive: true });
  fs.writeFileSync(profilesFile(), JSON.stringify({ activeProfileId, profiles: browserProfiles }, null, 2), { mode: 0o600 });
}
function getProfileSession(isPrivate = false) {
  if (!isPrivate) return session.fromPartition('persist:karsabt-profile-' + activeProfileId);
  if (!privateSessionPartition) privateSessionPartition = 'karsabt-private-' + randomUUID();
  return session.fromPartition(privateSessionPartition);
}

function secureProfileDataFile(profileId) {
  if (typeof profileId !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(profileId)) throw new Error('شناسه پروفایل نامعتبر است');
  if (!browserProfiles.some(profile => profile.id === profileId)) throw new Error('پروفایل یافت نشد');
  return path.join(app.getPath('userData'), 'secure-profile-data', profileId + '.bin');
}
function secureStorageStatus() {
  if (!safeStorage.isEncryptionAvailable()) return { available: false, backend: 'unavailable' };
  const backend = typeof safeStorage.getSelectedStorageBackend === 'function' ? safeStorage.getSelectedStorageBackend() : 'unknown';
  if (process.platform === 'linux' && backend === 'basic_text') return { available: false, backend, reason: 'secure-keyring-required' };
  return { available: true, backend };
}

function permissionStoreFile() { return path.join(app.getPath('userData'), 'site-permissions.json'); }
function readPermissionStore() {
  try {
    const value = JSON.parse(fs.readFileSync(permissionStoreFile(), 'utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}
function writePermissionStore(value) {
  fs.mkdirSync(path.dirname(permissionStoreFile()), { recursive: true });
  fs.writeFileSync(permissionStoreFile(), JSON.stringify(value, null, 2), { mode: 0o600 });
}
const permissionLabels = {
  geolocation: 'موقعیت مکانی',
  notifications: 'اعلان‌ها',
  media: 'دوربین یا میکروفون',
  midi: 'دسترسی MIDI',
  'clipboard-read': 'خواندن کلیپ‌بورد',
  'clipboard-sanitized-write': 'نوشتن در کلیپ‌بورد'
};
const permissionPolicyFile = () => path.join(app.getPath('userData'), 'site-permission-policies.json');
const defaultPermissionPolicy = () => ({ defaultPolicy: 'ask', blockedPermissions: [] });
function readPermissionPolicies() {
  try { const value = JSON.parse(fs.readFileSync(permissionPolicyFile(), 'utf8')); return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
  catch { return {}; }
}
function normalizePermissionPolicy(raw) {
  const valid = Object.keys(permissionLabels);
  return { defaultPolicy: raw?.defaultPolicy === 'block' ? 'block' : 'ask', blockedPermissions: Array.isArray(raw?.blockedPermissions) ? [...new Set(raw.blockedPermissions.filter(key => typeof key === 'string' && valid.includes(key)))] : [] };
}
function readProfilePermissionPolicy(profileId) { return normalizePermissionPolicy(readPermissionPolicies()[profileId]); }
function writeProfilePermissionPolicy(profileId, policy) {
  const all = readPermissionPolicies(); all[profileId] = normalizePermissionPolicy(policy);
  fs.mkdirSync(path.dirname(permissionPolicyFile()), { recursive: true });
  fs.writeFileSync(permissionPolicyFile(), JSON.stringify(all, null, 2), { mode: 0o600 });
  return all[profileId];
}
function isPermissionBlocked(profileId, permission) {
  const policy = readProfilePermissionPolicy(profileId);
  return policy.defaultPolicy === 'block' || policy.blockedPermissions.includes(permission);
}
const permissionPrompts = new Map();
function attachPermissionHandlers(browserSession, profileId, isPrivate = false) {
  if (isPrivate) {
    browserSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    browserSession.setPermissionCheckHandler(() => false);
    return;
  }
  browserSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) => {
    try {
      if (!Object.prototype.hasOwnProperty.call(permissionLabels, permission) || isPermissionBlocked(profileId, permission)) return false;
      const origin = new URL(requestingOrigin).origin;
      const store = readPermissionStore();
      return store?.[profileId]?.[origin]?.[permission] === true;
    } catch { return false; }
  });
  browserSession.setPermissionRequestHandler(async (contents, permission, callback, details) => {
    let origin = '';
    try {
      const raw = details?.requestingUrl || contents.getURL();
      const parsed = new URL(raw);
      if (parsed.protocol !== 'https:') { callback(false); return; }
      origin = parsed.origin;
    } catch { callback(false); return; }
    if (!Object.prototype.hasOwnProperty.call(permissionLabels, permission) || isPermissionBlocked(profileId, permission)) { callback(false); return; }
    const store = readPermissionStore();
    if (store?.[profileId]?.[origin]?.[permission] === true) { callback(true); return; }
    const promptKey = profileId + '|' + origin + '|' + permission;
    if (permissionPrompts.has(promptKey)) { callback(await permissionPrompts.get(promptKey)); return; }
    const prompt = (async () => {
      if (!win || win.isDestroyed()) return false;
      const result = await dialog.showMessageBox(win, {
        type: 'question', buttons: ['رد کردن', 'اجازه دادن'], defaultId: 0, cancelId: 0, noLink: true,
        title: 'درخواست مجوز سایت',
        message: 'این سایت درخواست دسترسی دارد:',
        detail: origin + '\\n\\nمجوز: ' + permissionLabels[permission] + '\\n\\nاجازه فقط برای همین سایت و همین پروفایل ذخیره می‌شود.'
      });
      const granted = result.response === 1;
      if (granted) {
        const latest = readPermissionStore();
        if (!latest[profileId] || typeof latest[profileId] !== 'object') latest[profileId] = {};
        if (!latest[profileId][origin] || typeof latest[profileId][origin] !== 'object') latest[profileId][origin] = {};
        latest[profileId][origin][permission] = true;
        writePermissionStore(latest);
      }
      return granted;
    })().catch(error => { logDiagnostic('permission-prompt-failed', error instanceof Error ? error.message : String(error)); return false; });
    permissionPrompts.set(promptKey, prompt);
    const granted = await prompt;
    permissionPrompts.delete(promptKey);
    callback(granted && !isPermissionBlocked(profileId, permission));
  });
}
function attachDownloadListener(browserSession) {
  if (downloadSessions.has(browserSession)) return;
  downloadSessions.add(browserSession);
  const owningProfileId = activeProfileId;
  attachPermissionHandlers(browserSession, owningProfileId, false);
  browserSession.on('will-download', (_event, item) => {
    const downloadId = randomUUID();
    activeDownloads.set(downloadId, item);
    activeDownloadProfiles.set(downloadId, owningProfileId);
    downloadSamples.set(downloadId, { receivedBytes: 0, at: Date.now() });
    item.setSaveDialogOptions({ title: 'ذخیره فایل دانلودی', buttonLabel: 'ذخیره', defaultPath: item.getFilename() });
    const startedAt = new Date().toISOString();
    const publish = (state) => {
      if (!win || win.isDestroyed() || activeProfileId !== owningProfileId) return;
      const receivedBytes = item.getReceivedBytes();
      const totalBytes = item.getTotalBytes();
      const now = Date.now();
      const previous = downloadSamples.get(downloadId) || { receivedBytes, at: now };
      const elapsedSeconds = Math.max(0, (now - previous.at) / 1000);
      const speedBps = state === 'progressing' && elapsedSeconds > 0
        ? Math.max(0, Math.round((receivedBytes - previous.receivedBytes) / elapsedSeconds)) : 0;
      const remainingSeconds = speedBps > 0 && totalBytes > receivedBytes
        ? Math.ceil((totalBytes - receivedBytes) / speedBps) : null;
      downloadSamples.set(downloadId, { receivedBytes, at: now });
      win.webContents.send('browser:download', { id: downloadId, url: item.getURL(), filename: item.getFilename(), state,
        receivedBytes, totalBytes, speedBps, remainingSeconds, savePath: item.getSavePath(),
        startedAt, profileId: owningProfileId });
    };
    activeDownloadPublishers.set(downloadId, publish);
    publish('progressing');
    item.on('updated', (_updateEvent, state) => publish(item.isPaused() ? 'paused' : state === 'interrupted' ? 'interrupted' : 'progressing'));
    item.once('done', (_doneEvent, state) => {
      publish(state);
      downloadSamples.delete(downloadId);
      if (state !== 'completed' && state !== 'interrupted') {
        activeDownloads.delete(downloadId);
        activeDownloadProfiles.delete(downloadId);
        activeDownloadPublishers.delete(downloadId);
      }
    });
  });
}



let updaterState = { status: 'idle', version: app.getVersion(), message: 'آماده بررسی به‌روزرسانی', percent: 0 };
function publishUpdaterState(patch) {
  updaterState = { ...updaterState, ...patch };
  if (win && !win.isDestroyed()) win.webContents.send('browser:update-state', updaterState);
}
function configureAutoUpdater() {
  if (!app.isPackaged || process.platform !== 'win32') return;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = {
    info: (...args) => logDiagnostic('updater-info', args.join(' ').slice(0, 500)),
    warn: (...args) => logDiagnostic('updater-warn', args.join(' ').slice(0, 500)),
    error: (...args) => logDiagnostic('updater-error', args.join(' ').slice(0, 500))
  };
  autoUpdater.on('checking-for-update', () => publishUpdaterState({ status: 'checking', message: 'در حال بررسی نسخه‌های جدید…', percent: 0 }));
  autoUpdater.on('update-available', info => {
    publishUpdaterState({ status: 'downloading', version: info.version, message: 'نسخه جدید پیدا شد؛ دریافت خودکار آغاز شد…', percent: 0 });
    autoUpdater.downloadUpdate().catch(error => {
      logDiagnostic('updater-auto-download-failed', error instanceof Error ? error.message : String(error));
      publishUpdaterState({ status: 'error', message: 'دانلود خودکار ناموفق بود. دوباره بررسی نسخه را اجرا کنید.' });
    });
  });
  autoUpdater.on('update-not-available', info => publishUpdaterState({ status: 'current', version: info.version || app.getVersion(), message: 'نرم‌افزار به‌روز است.', percent: 0 }));
  autoUpdater.on('download-progress', progress => publishUpdaterState({ status: 'downloading', percent: Math.max(0, Math.min(100, Math.round(progress.percent || 0))), message: 'در حال دریافت به‌روزرسانی…' }));
  autoUpdater.on('update-downloaded', info => publishUpdaterState({ status: 'downloaded', version: info.version, percent: 100, message: 'به‌روزرسانی دریافت شد و آماده نصب است.' }));
  autoUpdater.on('error', error => {
    logDiagnostic('updater-failed', error instanceof Error ? error.message : String(error));
    publishUpdaterState({ status: 'error', message: 'بررسی یا دریافت به‌روزرسانی ناموفق بود. اتصال اینترنت و انتشار GitHub را بررسی کنید.' });
  });
}

function browserBounds() {
  const [width, height] = win.getContentSize();
  return { x: 206, y: 120, width: Math.max(320, width - 206), height: Math.max(240, height - 148) };
}
function updateBrowserBounds() {
  for (const [id, view] of browserTabs) {
    const detached = detachedTabWindows.get(id);
    if (detached && !detached.isDestroyed()) {
      const [width, height] = detached.getContentSize();
      view.setBounds({ x: 0, y: 0, width: Math.max(320, width), height: Math.max(240, height) });
    } else if (win && !win.isDestroyed()) {
      view.setBounds(browserBounds());
    }
  }
}
function normalizeUrl(raw) {
  const value = String(raw || '').trim();
  if (!value) throw new Error('نشانی خالی است');
  const candidate = /^[a-zA-Z][a-zA-Z\\d+.-]*:/.test(value)
    ? value
    : (value.includes('.') && !value.includes(' ') ? `https://${value}` : `https://www.google.com/search?q=${encodeURIComponent(value)}`);
  const parsed = new URL(candidate);
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('فقط HTTP و HTTPS مجاز است');
  return parsed.toString();
}
function createBrowserTab(id, isPrivate = privateTabIds.has(String(id))) {
  const key = String(id);
  if (browserTabs.has(key)) return browserTabs.get(key);
  const browserSession = getProfileSession(isPrivate);
  if (isPrivate) {
    privateTabIds.add(key);
    if (!privateSessions.has(browserSession)) {
      privateSessions.add(browserSession);
      attachPermissionHandlers(browserSession, activeProfileId, true);
      browserSession.on('will-download', (_event, item) => item.cancel());
    }
  } else {
    attachDownloadListener(browserSession);
  }
  const view = new WebContentsView({
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      partition: isPrivate ? privateSessionPartition : 'persist:karsabt-profile-' + activeProfileId
    }
  });
  (win && !win.isDestroyed() ? win : null)?.contentView.addChildView(view);
  view.setBounds(browserBounds());
  view.setVisible(false);
  const publishHistory = (_event, target) => {
    if (!isPrivate && win && !win.isDestroyed()) win.webContents.send('browser:history', { url: target, title: view.webContents.getTitle() || new URL(target).hostname, visitedAt: new Date().toISOString() });
  };
  view.webContents.on('did-fail-load', (_event, errorCode, errorDescription, _validatedUrl, isMainFrame) => {
    if (isMainFrame) logDiagnostic('tab-load-failed', `code=${errorCode} ${errorDescription}`);
  });
  view.webContents.on('render-process-gone', (_event, details) => {
    logDiagnostic('tab-render-process-gone', `reason=${details.reason} exitCode=${details.exitCode}`);
  });
  view.webContents.on('did-navigate', publishHistory);
  view.webContents.on('did-navigate-in-page', publishHistory);
  view.webContents.on('will-navigate', (event, target) => {
    try {
      const parsed = new URL(target);
      if (!['http:', 'https:'].includes(parsed.protocol)) event.preventDefault();
    } catch { event.preventDefault(); }
  });
  view.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (['http:', 'https:'].includes(parsed.protocol)) view.webContents.loadURL(parsed.toString());
    } catch { /* ignore invalid URL */ }
    return { action: 'deny' };
  });
  browserTabs.set(key, view);
  return view;
}
function activateBrowserTab(id) {
  const key = String(id);
  for (const view of browserTabs.values()) view.setVisible(false);
  activeTabId = key;
  const view = browserTabs.get(key);
  if (!view) return;
  view.setVisible(true);
  updateBrowserBounds();
  const detached = detachedTabWindows.get(key);
  if (detached && !detached.isDestroyed()) detached.focus();
  else if (win && !win.isDestroyed()) win.focus();
}

function detachBrowserTab(id) {
  const key = String(id);
  const view = browserTabs.get(key);
  if (!view || !win || win.isDestroyed() || detachedTabWindows.has(key)) return false;
  win.contentView.removeChildView(view);
  const popup = new BrowserWindow({
    width: 1180, height: 820, minWidth: 640, minHeight: 420,
    parent: win, autoHideMenuBar: true, backgroundColor: '#f5f8fb',
    title: view.webContents.getTitle() || 'Karsabt Browser',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  detachedTabWindows.set(key, popup);
  popup.contentView.addChildView(view);
  const resize = () => {
    if (popup.isDestroyed()) return;
    const [width, height] = popup.getContentSize();
    view.setBounds({ x: 0, y: 0, width: Math.max(320, width), height: Math.max(240, height) });
  };
  popup.on('resize', resize);
  popup.on('close', event => {
    if (mainWindowClosing || !win || win.isDestroyed()) return;
    event.preventDefault();
    try { popup.contentView.removeChildView(view); } catch { /* view may already be detached */ }
    detachedTabWindows.delete(key);
    win.contentView.addChildView(view);
    view.setBounds(browserBounds());
    activateBrowserTab(key);
    popup.destroy();
  });
  popup.on('closed', () => {
    if (detachedTabWindows.get(key) === popup) detachedTabWindows.delete(key);
  });
  popup.show();
  activateBrowserTab(key);
  return true;
}
function closeBrowserTab(id) {
  const key = String(id);
  const view = browserTabs.get(key);
  if (!view) return;
  const detached = detachedTabWindows.get(key);
  try {
    if (detached && !detached.isDestroyed()) detached.contentView.removeChildView(view);
    else if (win && !win.isDestroyed()) win.contentView.removeChildView(view);
  } catch { /* the owning window may already be closing */ }
  if (detached && !detached.isDestroyed()) detached.destroy();
  detachedTabWindows.delete(key);
  view.webContents.close();
  browserTabs.delete(key);
  if (privateTabIds.delete(key) && privateTabIds.size === 0 && privateSessionPartition) {
    const expiredPartition = privateSessionPartition;
    privateSessionPartition = null;
    const expiredSession = session.fromPartition(expiredPartition);
    privateSessionCleanupPromise = Promise.allSettled([
      expiredSession.clearStorageData(),
      expiredSession.clearCache(),
      expiredSession.clearAuthCache()
    ]).finally(() => { privateSessionCleanupPromise = null; });
  }
  if (activeTabId === key) activeTabId = null;
}
function switchActiveProfile(profileId) {
  if (!browserProfiles.some(profile => profile.id === profileId)) throw new Error('پروفایل معتبر نیست');
  for (const [downloadId, item] of activeDownloads) {
    if (activeDownloadProfiles.get(downloadId) === activeProfileId && item.getState() === 'progressing') item.cancel();
  }
  for (const id of [...browserTabs.keys()]) closeBrowserTab(id);
  activeProfileId = profileId;
  saveProfiles();
  return { activeProfileId, profiles: browserProfiles };
}
function trustedUi(event) {
  return Boolean(win && !win.isDestroyed() && event.sender === win.webContents);
}

function createWindow() {
  mainWindowClosing = false;
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 900, minHeight: 650,
    backgroundColor: '#f5f8fb',
    title: 'Karsabt Browser',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  const devUrl = process.env.CAFEBROWSER_UI_URL;
  if (devUrl) win.loadURL(devUrl);
  else {
    const packagedUi = path.join(__dirname, '../ui/index.html');
    const workspaceUi = path.join(__dirname, '../../shared-ui/dist/index.html');
    win.loadFile(fs.existsSync(packagedUi) ? packagedUi : workspaceUi);
  }
  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, _validatedUrl, isMainFrame) => {
    if (isMainFrame) logDiagnostic('dashboard-load-failed', `code=${errorCode} ${errorDescription}`);
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    logDiagnostic('dashboard-render-process-gone', `reason=${details.reason} exitCode=${details.exitCode}`);
  });
  win.webContents.on('unresponsive', () => logDiagnostic('dashboard-unresponsive'));
  win.on('resize', updateBrowserBounds);
  win.on('close', () => { mainWindowClosing = true; });
  win.on('closed', () => {
    mainWindowClosing = true;
    for (const popup of detachedTabWindows.values()) { if (!popup.isDestroyed()) popup.destroy(); }
    detachedTabWindows.clear();
    for (const [id] of browserTabs) closeBrowserTab(id);
    win = null;
  });
}


ipcMain.handle('browser:update-state', event => {
  if (!trustedUi(event)) return null;
  return { ...updaterState, currentVersion: app.getVersion(), supported: app.isPackaged && process.platform === 'win32' };
});
ipcMain.handle('browser:update-check', async event => {
  if (!trustedUi(event) || !app.isPackaged || process.platform !== 'win32') return false;
  try { await autoUpdater.checkForUpdates(); return true; }
  catch (error) { logDiagnostic('updater-check-failed', error instanceof Error ? error.message : String(error)); publishUpdaterState({ status: 'error', message: 'اتصال به سرویس به‌روزرسانی برقرار نشد.' }); return false; }
});
ipcMain.handle('browser:update-download', async event => {
  if (!trustedUi(event) || !app.isPackaged || process.platform !== 'win32' || updaterState.status !== 'available') return false;
  try { await autoUpdater.downloadUpdate(); return true; }
  catch (error) { logDiagnostic('updater-download-failed', error instanceof Error ? error.message : String(error)); publishUpdaterState({ status: 'error', message: 'دانلود به‌روزرسانی ناموفق بود.' }); return false; }
});
ipcMain.handle('browser:update-install', event => {
  if (!trustedUi(event) || !app.isPackaged || process.platform !== 'win32' || updaterState.status !== 'downloaded') return false;
  setImmediate(() => autoUpdater.quitAndInstall(false, true));
  return true;
});

ipcMain.handle('browser:print-page', async event => {
  if (!trustedUi(event) || !activeTabId) return false;
  const view = browserTabs.get(activeTabId);
  if (!view || view.webContents.isDestroyed()) return false;
  try {
    const result = await dialog.showSaveDialog(win, {
      title: 'ذخیره صفحه به صورت PDF',
      defaultPath: 'karsabt-page.pdf',
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    });
    if (result.canceled || !result.filePath) return false;
    const pdf = await view.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
    await fs.promises.writeFile(result.filePath, pdf);
    return true;
  } catch (error) {
    logDiagnostic('print-to-pdf-failed', error instanceof Error ? error.message : String(error));
    return false;
  }
});
ipcMain.handle('browser:print-document', async event => {
  if (!trustedUi(event) || !activeTabId) return false;
  const view = browserTabs.get(activeTabId);
  if (!view || view.webContents.isDestroyed()) return false;
  return new Promise(resolve => {
    try {
      view.webContents.print({ silent: false, printBackground: true }, (success, failureReason) => {
        if (!success && failureReason) logDiagnostic('print-failed', failureReason);
        resolve(Boolean(success));
      });
    } catch (error) {
      logDiagnostic('print-failed', error instanceof Error ? error.message : String(error));
      resolve(false);
    }
  });
});
ipcMain.handle('browser:scanner-open', event => {
  if (!trustedUi(event)) return false;
  let command; let args = [];
  if (process.platform === 'win32') command = 'wiaacmgr.exe';
  else if (process.platform === 'darwin') { command = 'open'; args = ['-a', 'Image Capture']; }
  else command = 'simple-scan';
  return new Promise(resolve => {
    try {
      const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true });
      child.once('spawn', () => { child.unref(); resolve(true); });
      child.once('error', error => { logDiagnostic('scanner-launch-failed', error.message); resolve(false); });
    } catch (error) {
      logDiagnostic('scanner-launch-failed', error instanceof Error ? error.message : String(error));
      resolve(false);
    }
  });
});
ipcMain.handle('browser:site-permission-policy-read', event => {
  if (!trustedUi(event)) return defaultPermissionPolicy();
  return readProfilePermissionPolicy(activeProfileId);
});
ipcMain.handle('browser:site-permission-policy-write', (event, rawPolicy) => {
  if (!trustedUi(event) || !rawPolicy || typeof rawPolicy !== 'object' || Array.isArray(rawPolicy)) return false;
  if (!['ask', 'block'].includes(rawPolicy.defaultPolicy)) return false;
  if (!Array.isArray(rawPolicy.blockedPermissions) || rawPolicy.blockedPermissions.some(key => typeof key !== 'string' || !Object.prototype.hasOwnProperty.call(permissionLabels, key))) return false;
  try {
    const saved = writeProfilePermissionPolicy(activeProfileId, rawPolicy);
    for (const key of permissionPrompts.keys()) if (key.startsWith(activeProfileId + '|')) permissionPrompts.delete(key);
    logDiagnostic('site-permission-policy-updated', saved.defaultPolicy + ' blocked=' + saved.blockedPermissions.join(','));
    return saved;
  } catch (error) {
    logDiagnostic('site-permission-policy-write-failed', error instanceof Error ? error.message : String(error));
    return false;
  }
});
ipcMain.handle('browser:site-permissions-list', event => {
  if (!trustedUi(event)) return [];
  const profilePermissions = readPermissionStore()?.[activeProfileId];
  if (!profilePermissions || typeof profilePermissions !== 'object' || Array.isArray(profilePermissions)) return [];
  const result = [];
  for (const [origin, grants] of Object.entries(profilePermissions)) {
    let normalizedOrigin = '';
    try {
      const parsed = new URL(origin);
      if (parsed.protocol !== 'https:' || parsed.origin !== origin) continue;
      normalizedOrigin = parsed.origin;
    } catch { continue; }
    if (!grants || typeof grants !== 'object' || Array.isArray(grants)) continue;
    for (const [permission, allowed] of Object.entries(grants)) {
      if (allowed === true && Object.prototype.hasOwnProperty.call(permissionLabels, permission)) {
        result.push({ origin: normalizedOrigin, permission, label: permissionLabels[permission] });
      }
    }
  }
  return result.sort((a, b) => a.origin.localeCompare(b.origin) || a.label.localeCompare(b.label));
});
ipcMain.handle('browser:site-permission-revoke', (event, origin, permission) => {
  if (!trustedUi(event)) return false;
  if (typeof origin !== 'string' || origin.length > 2048 || typeof permission !== 'string' ||
      !Object.prototype.hasOwnProperty.call(permissionLabels, permission)) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'https:' || parsed.origin !== origin) return false;
    const store = readPermissionStore();
    const profilePermissions = store[activeProfileId];
    if (!profilePermissions || typeof profilePermissions !== 'object') return true;
    if (profilePermissions[origin] && typeof profilePermissions[origin] === 'object') {
      delete profilePermissions[origin][permission];
      if (!Object.keys(profilePermissions[origin]).length) delete profilePermissions[origin];
    }
    writePermissionStore(store);
    permissionPrompts.delete(activeProfileId + '|' + origin + '|' + permission);
    logDiagnostic('site-permission-revoked', origin + ' ' + permission);
    return true;
  } catch (error) {
    logDiagnostic('site-permission-revoke-failed', error instanceof Error ? error.message : String(error));
    return false;
  }
});
ipcMain.handle('browser:site-permissions-reset', event => {
  if (!trustedUi(event)) return false;
  try {
    const store = readPermissionStore();
    delete store[activeProfileId];
    writePermissionStore(store);
    for (const key of permissionPrompts.keys()) if (key.startsWith(activeProfileId + '|')) permissionPrompts.delete(key);
    logDiagnostic('site-permissions-reset', 'all saved permissions revoked for active profile');
    return true;
  } catch (error) {
    logDiagnostic('site-permissions-reset-failed', error instanceof Error ? error.message : String(error));
    return false;
  }
});
ipcMain.handle('browser:site-data-clear', async event => {
  if (!trustedUi(event)) return false;
  try {
    const browserSession = session.fromPartition('persist:karsabt-profile-' + activeProfileId);
    await Promise.all([
      browserSession.clearStorageData({
        storages: ['appcache', 'cookies', 'filesystem', 'indexdb', 'localstorage', 'shadercache', 'websql', 'serviceworkers', 'cachestorage']
      }),
      browserSession.clearCache(),
      browserSession.clearAuthCache()
    ]);
    const permissions = readPermissionStore();
    delete permissions[activeProfileId];
    writePermissionStore(permissions);
    logDiagnostic('site-data-cleared', 'active profile storage, cache, auth cache and saved permissions cleared');
    return true;
  } catch (error) {
    logDiagnostic('site-data-clear-failed', error instanceof Error ? error.message : String(error));
    return false;
  }
});
ipcMain.handle('browser:diagnostics-read', event => {
  if (!trustedUi(event)) return '';
  try {
    const file = diagnosticsFile();
    if (!fs.existsSync(file)) return '';
    return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).slice(-200).join('\n');
  } catch { return ''; }
});
ipcMain.handle('browser:diagnostics-clear', event => {
  if (!trustedUi(event)) return false;
  try {
    const file = diagnosticsFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '', { mode: 0o600 });
    return true;
  } catch { return false; }
});

ipcMain.handle('browser:secure-data-read', event => {
  if (!trustedUi(event)) return { available: false, data: null };
  const status = secureStorageStatus();
  if (!status.available) return { ...status, data: null };
  try {
    const file = secureProfileDataFile(activeProfileId);
    if (!fs.existsSync(file)) return { ...status, data: null };
    const encrypted = fs.readFileSync(file);
    const parsed = JSON.parse(safeStorage.decryptString(encrypted));
    if (!parsed || ![1, 2].includes(parsed.version) || !Array.isArray(parsed.customers) || !Array.isArray(parsed.orders)) throw new Error('فرمت داده رمزنگاری‌شده معتبر نیست');
    return { ...status, data: parsed };
  } catch (error) {
    logDiagnostic('secure-profile-data-read-failed', error instanceof Error ? error.message : String(error));
    return { ...status, data: null, error: 'secure-data-read-failed' };
  }
});
ipcMain.handle('browser:secure-data-write', (event, payload) => {
  if (!trustedUi(event)) return false;
  const status = secureStorageStatus();
  if (!status.available) return false;
  try {
    if (!payload || !Array.isArray(payload.customers) || !Array.isArray(payload.orders) || payload.customers.length > 5000 || payload.orders.length > 5000) return false;
    for (const key of ['groups', 'notices', 'history', 'downloads']) if (payload[key] !== undefined && !Array.isArray(payload[key])) return false;
    if (payload.preferences !== undefined && (typeof payload.preferences !== 'object' || payload.preferences === null || Array.isArray(payload.preferences))) return false;
    const serialized = JSON.stringify({ ...payload, version: 2 });
    if (Buffer.byteLength(serialized, 'utf8') > 10 * 1024 * 1024) return false;
    const file = secureProfileDataFile(activeProfileId);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const temporary = file + '.tmp';
    fs.writeFileSync(temporary, safeStorage.encryptString(serialized), { mode: 0o600 });
    fs.renameSync(temporary, file);
    try { fs.chmodSync(file, 0o600); } catch {}
    return true;
  } catch (error) {
    logDiagnostic('secure-profile-data-write-failed', error instanceof Error ? error.message : String(error));
    return false;
  }
});

ipcMain.handle('browser:profiles-list', event => { if (!trustedUi(event)) return null; return { activeProfileId, profiles: browserProfiles }; });
ipcMain.handle('browser:profiles-create', (event, name) => {
  if (!trustedUi(event)) return null;
  const cleanName = String(name || '').trim().slice(0, 40);
  if (!cleanName) throw new Error('نام پروفایل الزامی است');
  if (browserProfiles.length >= 20) throw new Error('حداکثر ۲۰ پروفایل قابل ساخت است');
  const profile = { id: randomUUID(), name: cleanName, createdAt: new Date().toISOString() };
  browserProfiles.push(profile); saveProfiles(); return profile;
});
ipcMain.handle('browser:profiles-switch', (event, id) => { if (!trustedUi(event)) return null; return switchActiveProfile(String(id)); });
ipcMain.handle('browser:tab-create', (event, id, isPrivate = false) => {
  if (!trustedUi(event)) return false;
  createBrowserTab(id, Boolean(isPrivate));
  return true;
});
ipcMain.handle('browser:tab-activate', (event, id) => {
  if (!trustedUi(event)) return false;
  activateBrowserTab(id);
  return true;
});
ipcMain.handle('browser:tab-detach', (event, id) => {
  if (!trustedUi(event)) return false;
  return detachBrowserTab(id);
});
ipcMain.handle('browser:tab-close', (event, id) => {
  if (!trustedUi(event)) return false;
  closeBrowserTab(id);
  return true;
});
ipcMain.handle('browser:navigate', async (event, raw, id) => {
  if (!trustedUi(event)) throw new Error('درخواست غیرمجاز');
  const key = String(id ?? activeTabId ?? '1');
  const url = normalizeUrl(raw);
  const view = createBrowserTab(key, privateTabIds.has(key));
  activateBrowserTab(key);
  await view.webContents.loadURL(url);
});
ipcMain.handle('browser:back', (event, id) => {
  if (!trustedUi(event)) return;
  const view = browserTabs.get(String(id ?? activeTabId));
  if (view?.webContents.canGoBack()) view.webContents.goBack();
});
ipcMain.handle('browser:forward', (event, id) => {
  if (!trustedUi(event)) return;
  const view = browserTabs.get(String(id ?? activeTabId));
  if (view?.webContents.canGoForward()) view.webContents.goForward();
});
ipcMain.handle('browser:reload', (event, id) => {
  if (!trustedUi(event)) return;
  browserTabs.get(String(id ?? activeTabId))?.webContents.reload();
});
ipcMain.handle('browser:download-open', async (event, id, savedPath) => {
  if (!trustedUi(event)) return;
  const item = activeDownloads.get(String(id));
  const targetPath = item?.getState() === 'completed' ? item.getSavePath() : String(savedPath || '');
  if (!targetPath || !path.isAbsolute(targetPath) || !fs.existsSync(targetPath)) return 'فایل در مسیر ذخیره‌شده پیدا نشد';
  return shell.openPath(targetPath);
});
ipcMain.handle('browser:download-cancel', (event, id) => {
  if (!trustedUi(event)) return;
  const item = activeDownloads.get(String(id));
  if (item && item.getState() === 'progressing') item.cancel();
});
ipcMain.handle('browser:download-pause', (event, id) => {
  if (!trustedUi(event)) return false;
  const key = String(id);
  const item = activeDownloads.get(key);
  if (!item || item.getState() !== 'progressing' || item.isPaused()) return false;
  item.pause();
  activeDownloadPublishers.get(key)?.('paused');
  return true;
});
ipcMain.handle('browser:download-resume', (event, id) => {
  if (!trustedUi(event)) return false;
  const key = String(id);
  const item = activeDownloads.get(key);
  if (!item || item.getState() !== 'progressing' || !item.isPaused()) return false;
  item.resume();
  activeDownloadPublishers.get(key)?.('progressing');
  return true;
});
ipcMain.handle('browser:download-reveal', (event, savedPath) => {
  if (!trustedUi(event)) return false;
  const targetPath = String(savedPath || '');
  if (!targetPath || !path.isAbsolute(targetPath) || !fs.existsSync(targetPath)) return false;
  shell.showItemInFolder(targetPath);
  return true;
});
ipcMain.handle('browser:show', (event, visible, id) => {
  if (!trustedUi(event)) return;
  if (visible && id !== undefined) activateBrowserTab(id);
  else if (!visible && activeTabId && browserTabs.has(activeTabId)) browserTabs.get(activeTabId).setVisible(false);
});

process.on('unhandledRejection', reason => {
  const message = reason instanceof Error ? reason.message : String(reason);
  try { logDiagnostic('unhandled-rejection', message); } catch { /* ignore logging failures */ }
});

app.whenReady().then(() => {
  loadProfiles();
  saveProfiles();
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  createWindow();
  configureAutoUpdater();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('before-quit', event => {
  if (quittingAfterPrivateCleanup) return;
  if (!privateSessionPartition && !privateSessionCleanupPromise) return;
  event.preventDefault();
  quittingAfterPrivateCleanup = true;
  for (const id of [...privateTabIds]) closeBrowserTab(id);
  if (privateSessionPartition) {
    const expiredPartition = privateSessionPartition;
    privateSessionPartition = null;
    const expiredSession = session.fromPartition(expiredPartition);
    privateSessionCleanupPromise = Promise.allSettled([
      expiredSession.clearStorageData(),
      expiredSession.clearCache(),
      expiredSession.clearAuthCache()
    ]).finally(() => { privateSessionCleanupPromise = null; });
  }
  Promise.resolve(privateSessionCleanupPromise).finally(() => app.quit());
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
