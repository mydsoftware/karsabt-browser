const { app, BrowserWindow, WebContentsView, ipcMain, session } = require('electron');
const path = require('node:path');

let win;
let browserView;
let browserVisible = false;

function browserBounds() {
  const [width, height] = win.getContentSize();
  return { x: 206, y: 120, width: Math.max(320, width - 206), height: Math.max(240, height - 148) };
}
function updateBrowserBounds() {
  if (browserView && browserVisible && win && !win.isDestroyed()) browserView.setBounds(browserBounds());
}
function normalizeUrl(raw) {
  const value = String(raw || '').trim();
  if (!value) throw new Error('نشانی خالی است');
  const candidate = /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(value)
    ? value
    : (value.includes('.') && !value.includes(' ') ? `https://${value}` : `https://www.google.com/search?q=${encodeURIComponent(value)}`);
  const parsed = new URL(candidate);
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('فقط HTTP و HTTPS مجاز است');
  return parsed.toString();
}

function createWindow() {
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

  browserView = new WebContentsView({
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      partition: 'persist:cafebrowser-default'
    }
  });
  win.contentView.addChildView(browserView);
  browserView.setBounds({ x: 206, y: 120, width: 1, height: 1 });
  browserView.setVisible(false);

  browserView.webContents.on('will-navigate', (event, target) => {
    try {
      const parsed = new URL(target);
      if (!['http:', 'https:'].includes(parsed.protocol)) event.preventDefault();
    } catch { event.preventDefault(); }
  });
  browserView.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (['http:', 'https:'].includes(parsed.protocol)) browserView.webContents.loadURL(parsed.toString());
    } catch { /* ignore invalid URL */ }
    return { action: 'deny' };
  });

  const devUrl = process.env.CAFEBROWSER_UI_URL;
  if (devUrl) win.loadURL(devUrl);
  else win.loadFile(path.join(__dirname, '../../shared-ui/dist/index.html'));

  win.on('resize', updateBrowserBounds);
  win.on('closed', () => { win = null; browserView = null; });
}

ipcMain.handle('browser:navigate', async (_event, raw) => {
  const url = normalizeUrl(raw);
  browserVisible = true;
  browserView.setVisible(true);
  updateBrowserBounds();
  await browserView.webContents.loadURL(url);
});
ipcMain.handle('browser:back', () => { if (browserView.webContents.canGoBack()) browserView.webContents.goBack(); });
ipcMain.handle('browser:forward', () => { if (browserView.webContents.canGoForward()) browserView.webContents.goForward(); });
ipcMain.handle('browser:reload', () => browserView.webContents.reload());
ipcMain.handle('browser:show', (_event, visible) => {
  browserVisible = Boolean(visible);
  browserView.setVisible(browserVisible);
  updateBrowserBounds();
});

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
