import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { decryptValue, encryptValue } from '../src/infrastructure/keystore/crypto';
import { createMemoryKeyStore, EncryptedFileKeyStore, initialiseKeyStore, KeyStoreAlreadyExistsError } from '../src/infrastructure/keystore/key-store';
import { importDemoCompactSecrets } from '../src/infrastructure/keystore/demo-import';
import { collectorKeyHash, exporterKeyHash, randomSalt, toHex } from '@cop/origin/commitments';
import { MIGRATIONS_DIR, migrateLegacySecrets } from '../src/infrastructure/db/client';
import { DrizzleStore, type Db } from '../src/infrastructure/db/drizzle-store';
import * as schema from '../src/infrastructure/db/schema';

const temporaryDirs: string[] = [];
afterEach(async () => {
  await Promise.all(temporaryDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('encrypted key store', () => {
  it('encrypts and authenticates per-record values', () => {
    const key = randomBytes(32);
    const plaintext = 'private-opening-value';
    const encrypted = encryptValue(plaintext, key);
    expect(JSON.stringify(encrypted)).not.toContain(plaintext);
    expect(decryptValue(encrypted, key)).toBe(plaintext);
    expect(() => decryptValue({ ...encrypted, tag: Buffer.alloc(16).toString('base64') }, key)).toThrow();
  });

  it('imports wallet mnemonics into an encrypted file and refuses to overwrite it', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'cop-keystore-'));
    temporaryDirs.push(dir);
    const adminPhrase = Array.from({ length: 24 }, (_, i) => `admin${i}`).join(' ');
    const exporterPhrase = Array.from({ length: 24 }, (_, i) => `exporter${i}`).join(' ');
    const adminFile = path.join(dir, 'admin.mnemonic');
    const exporterFile = path.join(dir, 'exporter.mnemonic');
    const keyStoreFile = path.join(dir, 'keystore.json.enc');
    await writeFile(adminFile, adminPhrase);
    await writeFile(exporterFile, exporterPhrase);

    await initialiseKeyStore(keyStoreFile, 'test-only-passphrase-123', adminFile, exporterFile);
    const bytes = await readFile(keyStoreFile, 'utf8');
    expect(bytes).not.toContain(adminPhrase);
    expect(bytes).not.toContain(exporterPhrase);
    const keyStore = await EncryptedFileKeyStore.open(keyStoreFile, 'test-only-passphrase-123');
    expect(keyStore.get('cardano.admin.mnemonic')).toBe(adminPhrase);
    expect(keyStore.get('cardano.exporter.mnemonic')).toBe(exporterPhrase);
    expect(keyStore.dataKey).toHaveLength(32);
    expect(keyStore.has('ed25519.exporter.default.private')).toBe(true);
    expect(keyStore.has('ed25519.exporter.default.public')).toBe(true);
    await expect(EncryptedFileKeyStore.open(keyStoreFile, 'incorrect-passphrase')).rejects.toThrow();
    await expect(initialiseKeyStore(keyStoreFile, 'test-only-passphrase-123', adminFile, exporterFile))
      .rejects.toBeInstanceOf(KeyStoreAlreadyExistsError);
  });

  it('encrypts producer, delivery and total openings before persisting them', async () => {
    const pg = new PGlite();
    try {
      const db = drizzle(pg, { schema });
      await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
      const store = new DrizzleStore(db as unknown as Db, randomBytes(32));
      const producerCode = 'TEST-KEY-1';
      const credSalt = '11'.repeat(32);
      await store.insertProducer({
        producerCode, product: 'cinnamon', districtId: 0, landSizeAcres: 1, capacityG: 100_000,
        giEligible: true, smallholder: true, periodYear: 2026, growerPhone: '+94770000000',
        growerPk: '22'.repeat(32), credSalt, credCommit: '33'.repeat(32), producerKey: '44'.repeat(32),
        leafIndex: null, issuerId: 'GI-SIM', revoked: false, aiCheck: null, midnightTx: null,
      });
      const rawProducer = await db.select({ credSalt: schema.producers.credSalt }).from(schema.producers);
      expect(rawProducer[0]!.credSalt).not.toContain(credSalt);
      expect((await store.findProducer(producerCode))?.credSalt).toBe(credSalt);

      const deliverySecret = '55'.repeat(32);
      const delivery = await store.insertDelivery({
        deliveryCode: 'DEL-KEY-1', producerCode, collectorId: 'COL-1', grams: 500,
        deliveryDate: '2026-12-01', status: 'pending', deliverySecret: null, deliveryCommit: null,
        leafIndex: null, midnightTx: null, failureCode: null,
      });
      await store.updateDelivery(delivery.id, { deliverySecret });
      const rawDelivery = await db.select({ secret: schema.deliveries.deliverySecret }).from(schema.deliveries);
      expect(rawDelivery[0]!.secret).not.toContain(deliverySecret);
      expect((await store.findDelivery(delivery.id))?.deliverySecret).toBe(deliverySecret);

      const totalSalt = '66'.repeat(32);
      await store.saveTotal({ producerCode, totalG: 500, totalSalt, totalCommit: '77'.repeat(32) });
      const rawTotal = await db.select({ salt: schema.producerTotals.totalSalt }).from(schema.producerTotals);
      expect(rawTotal[0]!.salt).not.toContain(totalSalt);
      expect((await store.getTotal(producerCode))?.totalSalt).toBe(totalSalt);
    } finally {
      await pg.close();
    }
  }, 20_000);

  it('moves legacy private keys and secrets out of plaintext database columns', async () => {
    const pg = new PGlite();
    try {
      await pg.exec(`
        create schema issuer; create schema collector; create schema exporter;
        create table issuer.producers (producer_code text, grower_secret char(64), cred_salt char(64));
        create table collector.deliveries (id text, delivery_secret char(64));
        create table collector.producer_totals (producer_code text, total_salt char(64));
        create table issuer.issuers (id text, role text, ed25519_pk char(64), ed25519_sk char(64));
        create table exporter.exporters (id text, ed25519_pk char(64), ed25519_sk char(64));
      `);
      const growerSecret = '88'.repeat(32);
      const credSalt = '99'.repeat(32);
      const deliverySecret = 'aa'.repeat(32);
      const totalSalt = 'bb'.repeat(32);
      const issuerPrivate = 'cc'.repeat(32);
      const issuerPublic = 'dd'.repeat(32);
      const exporterPrivate = 'ee'.repeat(32);
      const exporterPublic = 'ff'.repeat(32);
      await pg.query('insert into issuer.producers values ($1,$2,$3)', ['MIG-1', growerSecret, credSalt]);
      await pg.query('insert into collector.deliveries values ($1,$2)', ['delivery-1', deliverySecret]);
      await pg.query('insert into collector.producer_totals values ($1,$2)', ['MIG-1', totalSalt]);
      await pg.query('insert into issuer.issuers values ($1,$2,$3,$4)', ['ISS-1', 'gi', issuerPublic, issuerPrivate]);
      await pg.query('insert into exporter.exporters values ($1,$2,$3)', ['EXP-1', exporterPublic, exporterPrivate]);

      const keyStore = await createMemoryKeyStore();
      await migrateLegacySecrets(pg as unknown as import('pg').Pool, keyStore);
      expect(keyStore.get('compact.grower.MIG-1')).toBe(growerSecret);
      expect(keyStore.get('ed25519.issuer.ISS-1.private')).toBe(issuerPrivate);
      expect(keyStore.get('ed25519.exporter.EXP-1.private')).toBe(exporterPrivate);
      const stored = await pg.query<{ value: string }>('select cred_salt as value from issuer.producers');
      expect(decryptValue(JSON.parse(stored.rows[0]!.value), keyStore.dataKey)).toBe(credSalt);
      const storedDelivery = await pg.query<{ value: string }>('select delivery_secret as value from collector.deliveries');
      expect(decryptValue(JSON.parse(storedDelivery.rows[0]!.value), keyStore.dataKey)).toBe(deliverySecret);
      const storedTotal = await pg.query<{ value: string }>('select total_salt as value from collector.producer_totals');
      expect(decryptValue(JSON.parse(storedTotal.rows[0]!.value), keyStore.dataKey)).toBe(totalSalt);
    } finally {
      await pg.close();
    }
  }, 20_000);
});

describe('demo Compact secret import (ADR 0005)', () => {
  it('sets compact.collector and compact.exporter and returns only public key hashes', async () => {
    const store = await createMemoryKeyStore();
    const collector = randomSalt();
    const exporter = randomSalt();
    const out = await importDemoCompactSecrets(store, { collector, exporter });
    expect(store.get('compact.collector')).toBe(toHex(collector));
    expect(store.get('compact.exporter')).toBe(toHex(exporter));
    expect(out).toEqual({ 'compact.collector': toHex(collectorKeyHash(collector)), 'compact.exporter': toHex(exporterKeyHash(exporter)) });
    expect(JSON.stringify(out)).not.toContain(toHex(collector));
    expect(JSON.stringify(out)).not.toContain(toHex(exporter));
  });

  it('rejects a secret that is not 32 bytes and leaves the store unchanged', async () => {
    const store = await createMemoryKeyStore();
    const before = store.get('compact.exporter');
    await expect(importDemoCompactSecrets(store, { collector: randomSalt(), exporter: new Uint8Array(31) })).rejects.toThrow(/32 bytes/);
    expect(store.get('compact.exporter')).toBe(before);
  });
});
