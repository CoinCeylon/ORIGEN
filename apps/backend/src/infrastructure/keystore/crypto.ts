import { createCipheriv, createDecipheriv, randomBytes, scrypt as scryptCallback } from 'node:crypto';
const CIPHER = 'aes-256-gcm';
const KEY_BYTES = 32;
const deriveKey = (passphrase: string, salt: Uint8Array) => new Promise<Buffer>((resolve, reject) => {
  scryptCallback(passphrase, salt, KEY_BYTES, { N: 32_768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, key) => {
    if (error) reject(error);
    else resolve(key as Buffer);
  });
});

export type EncryptedValue = { v: 1; iv: string; tag: string; data: string };

export function encryptValue(value: string, key: Uint8Array): EncryptedValue {
  if (key.byteLength !== KEY_BYTES) throw new Error('Encryption key must be 32 bytes');
  const iv = randomBytes(12);
  const cipher = createCipheriv(CIPHER, key, iv);
  const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return { v: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') };
}

export function decryptValue(value: EncryptedValue, key: Uint8Array): string {
  if (value.v !== 1 || key.byteLength !== KEY_BYTES) throw new Error('Unsupported encrypted value');
  const decipher = createDecipheriv(CIPHER, key, Buffer.from(value.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(value.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(value.data, 'base64')), decipher.final()]).toString('utf8');
}

export type KeyStoreEnvelope = {
  format: 'cop-keystore'; version: 1; kdf: 'scrypt'; salt: string; iv: string; tag: string; ciphertext: string;
};

export async function encryptKeyStore(payload: unknown, passphrase: string): Promise<KeyStoreEnvelope> {
  if (passphrase.length < 12) throw new Error('KEYSTORE_PASSPHRASE must be at least 12 characters');
  const salt = randomBytes(16);
  const key = await deriveKey(passphrase, salt);
  const iv = randomBytes(12);
  const cipher = createCipheriv(CIPHER, key, iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  return {
    format: 'cop-keystore', version: 1, kdf: 'scrypt', salt: salt.toString('base64'),
    iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64'),
  };
}

export async function decryptKeyStore(envelope: KeyStoreEnvelope, passphrase: string): Promise<unknown> {
  if (envelope.format !== 'cop-keystore' || envelope.version !== 1 || envelope.kdf !== 'scrypt') {
    throw new Error('Unsupported key store format');
  }
  const key = await deriveKey(passphrase, Buffer.from(envelope.salt, 'base64'));
  const decipher = createDecipheriv(CIPHER, key, Buffer.from(envelope.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
  const plaintext = Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, 'base64')), decipher.final()]).toString('utf8');
  return JSON.parse(plaintext) as unknown;
}
