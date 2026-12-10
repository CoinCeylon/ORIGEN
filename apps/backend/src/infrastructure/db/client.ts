import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import * as schema from './schema';
import type { KeyStore } from '../keystore/key-store';
import { encryptValue } from '../keystore/crypto';

export const MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../drizzle');

export async function connectDb(databaseUrl: string, keyStore: KeyStore) {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    await migrateLegacySecrets(pool, keyStore);
    const db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
    return { db, close: () => pool.end() };
  } catch (error) {
    await pool.end();
    throw error;
  }
}

/** Move legacy plaintext private keys into the encrypted key store and encrypt old openings. */
export async function migrateLegacySecrets(pool: pg.Pool, keyStore: KeyStore) {
  const hasColumn = async (qualified: string, column: string) => {
    const [schemaName, tableName] = qualified.split('.');
    const result = await pool.query<{ present: boolean }>(
      'select exists (select 1 from information_schema.columns where table_schema = $1 and table_name = $2 and column_name = $3) as present',
      [schemaName, tableName, column],
    );
    return result.rows[0]?.present === true;
  };
  const columnType = async (qualified: string, column: string) => {
    const [schemaName, tableName] = qualified.split('.');
    const result = await pool.query<{ data_type: string }>(
      'select data_type from information_schema.columns where table_schema = $1 and table_name = $2 and column_name = $3',
      [schemaName, tableName, column],
    );
    return result.rows[0]?.data_type ?? null;
  };
  const isEnvelope = (value: string) => {
    try {
      const parsed = JSON.parse(value) as { v?: number; iv?: string; tag?: string; data?: string };
      return parsed.v === 1 && typeof parsed.iv === 'string' && typeof parsed.tag === 'string' && typeof parsed.data === 'string';
    } catch { return false; }
  };
  const encryptColumn = async (table: string, idColumn: string, column: string) => {
    if (!await hasColumn(table, column)) return;
    if (await columnType(table, column) !== 'text') {
      await pool.query(`alter table ${table} alter column ${column} type text using ${column}::text`);
    }
    const rows = await pool.query<{ id: string; value: string | null }>(`select ${idColumn} as id, ${column} as value from ${table} where ${column} is not null`);
    for (const row of rows.rows) {
      if (row.value !== null && !isEnvelope(row.value)) {
        const encrypted = JSON.stringify(encryptValue(row.value.trim(), keyStore.dataKey));
        await pool.query(`update ${table} set ${column} = $1 where ${idColumn} = $2`, [encrypted, row.id]);
      }
    }
  };

  if (await hasColumn('issuer.producers', 'grower_secret')) {
    const rows = await pool.query<{ producer_code: string; grower_secret: string }>(
      'select producer_code, grower_secret from issuer.producers',
    );
    await keyStore.setMany(Object.fromEntries(rows.rows.map((row) => [`compact.grower.${row.producer_code}`, row.grower_secret.trim()])));
  }
  await encryptColumn('issuer.producers', 'producer_code', 'cred_salt');
  await encryptColumn('collector.deliveries', 'id', 'delivery_secret');
  await encryptColumn('collector.producer_totals', 'producer_code', 'total_salt');

  if (await hasColumn('issuer.issuers', 'ed25519_sk')) {
    const rows = await pool.query<{ id: string; role: string; ed25519_pk: string; ed25519_sk: string }>(
      'select id, role, ed25519_pk, ed25519_sk from issuer.issuers',
    );
    await keyStore.setMany(Object.fromEntries(rows.rows.flatMap((row) => [
      [`ed25519.issuer.${row.id}.private`, row.ed25519_sk.trim()],
      [`ed25519.issuer.${row.id}.public`, row.ed25519_pk.trim()],
    ])));
  }
  if (await hasColumn('exporter.exporters', 'ed25519_sk')) {
    const rows = await pool.query<{ id: string; ed25519_pk: string; ed25519_sk: string }>(
      'select id, ed25519_pk, ed25519_sk from exporter.exporters',
    );
    await keyStore.setMany(Object.fromEntries(rows.rows.flatMap((row) => [
      [`ed25519.exporter.${row.id}.private`, row.ed25519_sk.trim()],
      [`ed25519.exporter.${row.id}.public`, row.ed25519_pk.trim()],
    ])));
  }
}
