export interface EncryptedBackupEnvelope {
  format: 'karsabt-encrypted-backup';
  version: 1;
  cipher: 'AES-256-GCM';
  kdf: 'PBKDF2-SHA256';
  iterations: 310000;
  salt: string;
  iv: string;
  ciphertext: string;
}
export function encryptBackupPayload(payload: unknown, password: string): Promise<EncryptedBackupEnvelope>;
export function decryptBackupEnvelope(envelope: EncryptedBackupEnvelope, password: string): Promise<unknown>;
