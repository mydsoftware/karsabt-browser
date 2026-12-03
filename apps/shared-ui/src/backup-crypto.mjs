const FORMAT = 'karsabt-encrypted-backup';
const ITERATIONS = 310000;
const MAX_CIPHERTEXT_BYTES = 30 * 1024 * 1024;

function toBase64(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function fromBase64(value) {
  if (typeof value !== 'string' || value.length > Math.ceil(MAX_CIPHERTEXT_BYTES * 4 / 3) + 8 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new Error('ساختار داده رمزنگاری‌شده معتبر نیست.');
  }
  const binary = atob(value);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

async function deriveKey(password, salt) {
  const saltBuffer = new ArrayBuffer(salt.byteLength);
  new Uint8Array(saltBuffer).set(salt);
  const material = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBuffer, iterations: ITERATIONS, hash: 'SHA-256' },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
  );
}

export async function encryptBackupPayload(payload, password) {
  if (typeof password !== 'string' || password.length < 10) {
    throw new Error('رمز پشتیبان باید حداقل ۱۰ نویسه باشد.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  if (plaintext.byteLength > MAX_CIPHERTEXT_BYTES - 16) {
    throw new Error('حجم اطلاعات پشتیبان بیش از حد مجاز است.');
  }
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  return {
    format: FORMAT,
    version: 1,
    cipher: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: ITERATIONS,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext))
  };
}

export async function decryptBackupEnvelope(envelope, password) {
  if (!envelope || envelope.format !== FORMAT || envelope.version !== 1 ||
      envelope.cipher !== 'AES-256-GCM' || envelope.kdf !== 'PBKDF2-SHA256' ||
      envelope.iterations !== ITERATIONS) {
    throw new Error('نسخه یا ساختار فایل پشتیبان رمزنگاری‌شده پشتیبانی نمی‌شود.');
  }
  const salt = fromBase64(envelope.salt);
  const iv = fromBase64(envelope.iv);
  const ciphertext = fromBase64(envelope.ciphertext);
  if (salt.length !== 16 || iv.length !== 12 || ciphertext.length < 16 ||
      ciphertext.length > MAX_CIPHERTEXT_BYTES) {
    throw new Error('طول داده‌های رمزنگاری‌شده معتبر نیست.');
  }
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error('رمز پشتیبان وارد نشده است.');
  }
  const key = await deriveKey(password, salt);
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
  return JSON.parse(new TextDecoder().decode(plaintext));
}
