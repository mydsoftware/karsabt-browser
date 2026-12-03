import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { decryptBackupEnvelope, encryptBackupPayload } from '../apps/shared-ui/src/backup-crypto.mjs';

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const sample = {
  product: 'Karsabt Browser',
  schemaVersion: 3,
  data: {
    customers: [{ id: 'c1', name: 'آزمایشی', phone: '09120000000' }],
    orders: [{ id: 'o1', customerId: 'c1', service: 'ثبت شرکت', amount: 8000000 }]
  }
};

test('encrypted backup round-trips structured Persian profile data', async () => {
  const envelope = await encryptBackupPayload(sample, 'Strong-Test-Password-2026');
  assert.equal(envelope.format, 'karsabt-encrypted-backup');
  assert.equal(envelope.cipher, 'AES-256-GCM');
  assert.deepEqual(await decryptBackupEnvelope(envelope, 'Strong-Test-Password-2026'), sample);
  assert.equal(JSON.stringify(envelope).includes('09120000000'), false);
});

test('each export uses fresh salt and IV', async () => {
  const first = await encryptBackupPayload(sample, 'Strong-Test-Password-2026');
  const second = await encryptBackupPayload(sample, 'Strong-Test-Password-2026');
  assert.notEqual(first.salt, second.salt);
  assert.notEqual(first.iv, second.iv);
});

test('wrong password is rejected', async () => {
  const envelope = await encryptBackupPayload(sample, 'Strong-Test-Password-2026');
  await assert.rejects(() => decryptBackupEnvelope(envelope, 'Wrong-Test-Password-2026'));
});

test('tampered ciphertext is rejected', async () => {
  const envelope = await encryptBackupPayload(sample, 'Strong-Test-Password-2026');
  const bytes = Buffer.from(envelope.ciphertext, 'base64');
  bytes[bytes.length - 1] ^= 1;
  await assert.rejects(() => decryptBackupEnvelope({ ...envelope, ciphertext: bytes.toString('base64') }, 'Strong-Test-Password-2026'));
});

test('malformed envelope and weak export password are rejected', async () => {
  await assert.rejects(() => encryptBackupPayload(sample, 'short'));
  await assert.rejects(() => decryptBackupEnvelope({ format: 'unknown' }, 'Strong-Test-Password-2026'));
});
