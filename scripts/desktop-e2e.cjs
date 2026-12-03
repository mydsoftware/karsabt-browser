const assert = require('node:assert/strict');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { _electron } = require(path.join(__dirname, '..', 'apps', 'desktop', 'node_modules', 'playwright'));

const desktopDir = path.resolve(__dirname, '..', 'apps', 'desktop');
const electronBinary = require(path.join(desktopDir, 'node_modules', 'electron'));

async function main() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karsabt-e2e-'));
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><head><title>Karsabt E2E Fixture</title></head><body><h1 id="fixture">Browser test page</h1></body></html>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const fixtureUrl = 'http://127.0.0.1:' + address.port + '/fixture';

  let app;
  try {
    app = await _electron.launch({
      executablePath: electronBinary,
      args: [desktopDir, '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + tempDir],
      env: {
        ...process.env,
        ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
        KARSABT_E2E: '1'
      },
      timeout: 60000
    });

    const page = await app.firstWindow();
    await page.waitForLoadState('domcontentloaded', { timeout: 60000 });
    await page.waitForFunction(() => Boolean(window.cafeBrowser), null, { timeout: 30000 });
    assert.match(await page.title(), /Karsabt/i, 'dashboard window should load');

    const profiles = await page.evaluate(() => window.cafeBrowser.listProfiles());
    assert.ok(profiles && profiles.profiles.some(profile => profile.id === 'default'), 'default profile should exist');

    const profileA = await page.evaluate(() => window.cafeBrowser.createProfile('آزمون پروفایل الف'));
    const profileB = await page.evaluate(() => window.cafeBrowser.createProfile('آزمون پروفایل ب'));
    assert.ok(profileA.id && profileB.id && profileA.id !== profileB.id, 'profile IDs should be unique');

    await page.evaluate(id => window.cafeBrowser.switchProfile(id), profileA.id);
    assert.equal((await page.evaluate(() => window.cafeBrowser.listProfiles())).activeProfileId, profileA.id);

    assert.equal(await page.evaluate(() => window.cafeBrowser.createTab('e2e-main', false)), true);
    await page.evaluate(url => window.cafeBrowser.navigate(url, 'e2e-main'), fixtureUrl);
    const firstTab = await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      const view = win.contentView.children.find(child => child.webContents.getURL().includes('/fixture'));
      return view ? { url: view.webContents.getURL(), title: view.webContents.getTitle() } : null;
    });
    assert.ok(firstTab && firstTab.url.startsWith(fixtureUrl), 'regular tab should navigate to local fixture');
    assert.equal(firstTab.title, 'Karsabt E2E Fixture');

    await app.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      const view = win.contentView.children.find(child => child.webContents.getURL().includes('/fixture'));
      await view.webContents.executeJavaScript("document.cookie = 'profile_marker=alpha; path=/'");
    });

    assert.equal(await page.evaluate(() => window.cafeBrowser.createTab('e2e-second', false)), true);
    await page.evaluate(url => window.cafeBrowser.navigate(url, 'e2e-second'), fixtureUrl);
    const tabCount = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.length);
    assert.equal(tabCount, 2, 'two regular tabs should coexist');

    await page.evaluate(id => window.cafeBrowser.switchProfile(id), profileB.id);
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.length), 0,
      'switching profile should close previous profile tabs');

    await page.evaluate(() => window.cafeBrowser.createTab('e2e-profile-b', false));
    await page.evaluate(url => window.cafeBrowser.navigate(url, 'e2e-profile-b'), fixtureUrl);
    const profileBCookie = await app.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      const view = win.contentView.children.find(child => child.webContents.getURL().includes('/fixture'));
      return view.webContents.executeJavaScript('document.cookie');
    });
    assert.equal(profileBCookie, '', 'cookies must not leak between profiles');

    await page.evaluate(() => window.cafeBrowser.createTab('e2e-private', true));
    await page.evaluate(url => window.cafeBrowser.navigate(url, 'e2e-private'), fixtureUrl);
    const privateCookieBefore = await app.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      const view = win.contentView.children.find(child => child.webContents.getURL().includes('/fixture'));
      return view.webContents.executeJavaScript('document.cookie');
    });
    assert.equal(privateCookieBefore, '', 'private session must start without regular profile cookies');

    await page.evaluate(() => window.cafeBrowser.closeTab('e2e-private'));
    await page.evaluate(() => window.cafeBrowser.closeTab('e2e-profile-b'));
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.length), 0,
      'closing tabs should remove their web contents views');

    await page.evaluate(id => window.cafeBrowser.switchProfile(id), profileA.id);
    await page.evaluate(() => window.cafeBrowser.createTab('e2e-persisted', false));
    await page.evaluate(url => window.cafeBrowser.navigate(url, 'e2e-persisted'), fixtureUrl);
    const profileACookie = await app.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      const view = win.contentView.children.find(child => child.webContents.getURL().includes('/fixture'));
      return view.webContents.executeJavaScript('document.cookie');
    });
    assert.match(profileACookie, /profile_marker=alpha/, 'profile cookies should persist within their own profile');

    await page.evaluate(() => window.cafeBrowser.closeTab('e2e-persisted'));
    await page.evaluate(() => window.cafeBrowser.switchProfile('default'));
    await assert.rejects(
      page.evaluate(url => window.cafeBrowser.navigate(url, 'e2e-invalid'), 'javascript:alert(1)'),
      /فقط HTTP و HTTPS مجاز است/
    );

    console.log('PASS: Electron dashboard startup');
    console.log('PASS: independent profile creation and switching');
    console.log('PASS: real WebContentsView navigation and multiple tabs');
    console.log('PASS: profile cookie isolation and persistence');
    console.log('PASS: private session isolation and cleanup');
    console.log('PASS: tab closing and unsafe URL rejection');
  } finally {
    if (app) await app.close().catch(() => {});
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
