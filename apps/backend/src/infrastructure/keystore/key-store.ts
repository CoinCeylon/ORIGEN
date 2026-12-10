import { randomBytes } from 'node:crypto';
import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { generateKeyPair } from '@cop/crypto';
import { z } from 'zod';
import { decryptKeyStore, encryptKeyStore, type KeyStoreEnvelope } from './crypto';

const KeyStorePayload = z.object({ version: z.literal(1), dataKey: z.string().regex(/^[0-9a-f]{64}$/), keys: z.record(z.string(), z.string()) }).strict();
export type KeyStoreData = z.infer<typeof KeyStorePayload>;

export interface KeyStore {
  get(name: string): string;
  has(name: string): boolean;
  set(name: string, value: string): Promise<void>;
  setMany(values: Record<string, string>): Promise<void>;
  readonly dataKey: Uint8Array;
}

export class MemoryKeyStore implements KeyStore {
  constructor(private readonly data: KeyStoreData) {}
  get dataKey() { return Buffer.from(this.data.dataKey, 'hex'); }
  get(name: string) {
    const value = this.data.keys[name];
    if (!value) throw new Error(`Missing key store entry: ${name}`);
    return value;
  }
  has(name: string) { return Object.hasOwn(this.data.keys, name); }
  async set(name: string, value: string) { await this.setMany({ [name]: value }); }
  async setMany(values: Record<string, string>) { Object.assign(this.data.keys, values); }
}

export function emptyKeyStoreData(): KeyStoreData {
  return { version: 1, dataKey: randomBytes(32).toString('hex'), keys: {} };
}

/** In-memory equivalent of the generated bootstrap entries for tests and local mock mode. */
export async function createMemoryKeyStore() {
  const store = new MemoryKeyStore(emptyKeyStoreData());
  const entries: Record<string, string> = {};
  for (const name of ['admin', 'collector', 'exporter', 'issuer.gi', 'issuer.edb', 'issuer.slsi', 'grower']) {
    entries[`compact.${name}`] = randomBytes(32).toString('hex');
  }
  for (const role of ['gi', 'edb', 'slsi', 'dea']) {
    const pair = await generateKeyPair();
    entries[`ed25519.issuer.${role}.private`] = pair.privateKey;
    entries[`ed25519.issuer.${role}.public`] = pair.publicKey;
  }
  const exporter = await generateKeyPair();
  entries['ed25519.exporter.default.private'] = exporter.privateKey;
  entries['ed25519.exporter.default.public'] = exporter.publicKey;
  entries['midnight.seed'] = randomBytes(32).toString('hex');
  await store.setMany(entries);
  return store;
}

export class KeyStoreAlreadyExistsError extends Error {
  constructor() {
    super('Encrypted key store already exists; it was left unchanged. Do not run keys:init again.');
  }
}

export class EncryptedFileKeyStore implements KeyStore {
  private constructor(private readonly data: KeyStoreData, private readonly file: string, private readonly passphrase: string) {}
  get dataKey() { return Buffer.from(this.data.dataKey, 'hex'); }
  get(name: string) {
    const value = this.data.keys[name];
    if (!value) throw new Error(`Missing key store entry: ${name}`);
    return value;
  }
  has(name: string) { return Object.hasOwn(this.data.keys, name); }
  async set(name: string, value: string) {
    await this.setMany({ [name]: value });
  }
  async setMany(values: Record<string, string>) {
    Object.assign(this.data.keys, values);
    await this.save();
  }
  private async save() {
    const envelope = await encryptKeyStore(this.data, this.passphrase);
    const temporary = `${this.file}.${randomBytes(8).toString('hex')}.tmp`;
    await writeFile(temporary, `${JSON.stringify(envelope, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    await rename(temporary, this.file);
  }
  static async open(file: string, passphrase: string) {
    if (passphrase.length < 12) throw new Error('KEYSTORE_PASSPHRASE must be at least 12 characters');
    const raw = JSON.parse(await readFile(file, 'utf8')) as KeyStoreEnvelope;
    const data = KeyStorePayload.parse(await decryptKeyStore(raw, passphrase));
    return new EncryptedFileKeyStore(data, file, passphrase);
  }
}

export async function initialiseKeyStore(file: string, passphrase: string, adminMnemonicFile: string, exporterMnemonicFile: string) {
  const absolute = path.resolve(file);
  await mkdir(path.dirname(absolute), { recursive: true });
  try {
    await access(absolute);
    throw new KeyStoreAlreadyExistsError();
  } catch (error) {
    if (error instanceof KeyStoreAlreadyExistsError) throw error;
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const data = emptyKeyStoreData();
  const putRandom = (key: string) => { data.keys[key] = randomBytes(32).toString('hex'); };
  for (const name of ['admin', 'collector', 'exporter', 'issuer.gi', 'issuer.edb', 'issuer.slsi', 'grower']) putRandom(`compact.${name}`);
  for (const role of ['gi', 'edb', 'slsi', 'dea']) {
    const pair = await generateKeyPair();
    data.keys[`ed25519.issuer.${role}.private`] = pair.privateKey;
    data.keys[`ed25519.issuer.${role}.public`] = pair.publicKey;
  }
  const exporterPair = await generateKeyPair();
  data.keys['ed25519.exporter.default.private'] = exporterPair.privateKey;
  data.keys['ed25519.exporter.default.public'] = exporterPair.publicKey;
  data.keys['midnight.seed'] = randomBytes(32).toString('hex');
  // These are imported as opaque text and never included in errors or output.
  data.keys['cardano.admin.mnemonic'] = (await readFile(adminMnemonicFile, 'utf8')).trim().split(/\s+/).join(' ');
  data.keys['cardano.exporter.mnemonic'] = (await readFile(exporterMnemonicFile, 'utf8')).trim().split(/\s+/).join(' ');
  for (const name of ['cardano.admin.mnemonic', 'cardano.exporter.mnemonic']) {
    if (data.keys[name]!.split(' ').length !== 24) throw new Error('Cardano mnemonic files must contain 24 words');
  }
  const envelope = await encryptKeyStore(data, passphrase);
  await writeFile(absolute, `${JSON.stringify(envelope, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
}
