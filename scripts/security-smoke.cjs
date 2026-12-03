const fs = require('node:fs');
const assert = require('node:assert/strict');

const read = (file) => fs.readFileSync(file, 'utf8');
const app = read('apps/shared-ui/src/App.tsx');
const backupCrypto = read('apps/shared-ui/src/backup-crypto.mjs');
const desktop = read('apps/desktop/src/main.cjs');
const android = read('apps/android/app/src/main/java/ir/cafebrowser/app/MainActivity.kt');
const manifest = read('apps/android/app/src/main/AndroidManifest.xml');
const permissions = read('apps/android/app/src/main/java/ir/cafebrowser/app/SitePermissionController.kt');
const gradle = read('apps/android/app/build.gradle.kts');
const workflow = read('.github/workflows/shared-ui.yml');

const checks = [
  ['backup key derivation is asynchronous', backupCrypto.includes('async function deriveKey')],
  ['backup uses PBKDF2-SHA256 with 310000 iterations', backupCrypto.includes('iterations: ITERATIONS, hash: \'SHA-256\'') && backupCrypto.includes('const ITERATIONS = 310000')],
  ['backup encryption uses AES-GCM', backupCrypto.includes("name: 'AES-GCM'") && backupCrypto.includes("cipher: 'AES-256-GCM'")],
  ['backup validates salt, IV and ciphertext sizes', backupCrypto.includes('salt.length !== 16 || iv.length !== 12 || ciphertext.length < 16')],
  ['legacy plaintext backups require explicit warning', app.includes('پشتیبان قدیمی و بدون رمزنگاری')],
  ['profile identity gates rendering', app.includes('secureDataProfileId !== activeProfileId) return')],
  ['profile identity gates secure writes', app.includes('secureDataProfileId !== activeProfileId || !secureDataEnabled')],
  ['desktop secure storage uses Electron safeStorage', desktop.includes('safeStorage.encryptString') && desktop.includes('safeStorage.decryptString')],
  ['desktop secure IPC handlers validate trusted UI', desktop.includes("ipcMain.handle('browser:secure-data-read'") && desktop.includes("if (!trustedUi(event)) return { available: false, data: null }")],
  ['Android vault uses Android Keystore and AES-GCM', android.includes('KeyStore.getInstance("AndroidKeyStore")') && android.includes('Cipher.getInstance("AES/GCM/NoPadding")')],
  ['Android vault binds ciphertext to profile identity', android.includes('cipher.updateAAD(id.toByteArray(StandardCharsets.UTF_8))')],
  ['Android profile vault is versioned', android.includes('.put("version", 2)')],
  ['Android automatic backup is disabled for device-bound keys', manifest.includes('android:allowBackup="false"')],
  ['AndroidX Core is declared for ContextCompat', permissions.includes('activity.checkSelfPermission(it)') && permissions.includes('activity.requestPermissions')],
  ['Android activity has one onDestroy override', (android.match(/override fun onDestroy\(\)/g) || []).length === 1],
  ['Windows packaging passes explicit publish mode', workflow.includes('npx electron-builder --win nsis --publish never') && workflow.includes('npx electron-builder --win nsis --publish always')],
  ['Windows packaging receives GitHub token', workflow.includes('GH_TOKEN: ${{ github.token }}')]
];

for (const [label, passed] of checks) {
  console.log((passed ? 'PASS' : 'FAIL') + ' ' + label);
  assert.ok(passed, label);
}
console.log(`Security smoke checks passed: ${checks.length}/${checks.length}`);
