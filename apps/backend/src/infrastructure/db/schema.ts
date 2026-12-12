import { sql } from 'drizzle-orm';
import {
  bigint, boolean, char, check, date, index, integer, jsonb, numeric, pgSchema, pgTable, primaryKey, smallint, text, timestamp, uuid,
} from 'drizzle-orm/pg-core';
import type { AiFlag } from '@cop/shared';

/** One Postgres schema per simulated organisation (design §10.1). */
export const issuer = pgSchema('issuer');
export const collector = pgSchema('collector');
export const ops = pgSchema('ops');

/**
 * Cache of public Cardano records (label 20261), filled by the chain reader in real mode.
 * idx = the record's position in chain order. signer_ok / sig_ok = the trust checks of design §8.2.
 */
export const chainRecords = pgTable('chain_records', {
  txHash: text('tx_hash').notNull(),
  idx: integer('idx').notNull(),
  type: text('type').notNull(),
  payload: jsonb('payload').$type<import('../../application/ports').RegistryRecord>().notNull(),
  signerOk: boolean('signer_ok').notNull(),
  sigOk: boolean('sig_ok').notNull(),
  blockTime: timestamp('block_time', { withTimezone: true }),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.txHash, t.idx] }),
  index('chain_records_type_block_time_idx').on(t.type, t.blockTime),
]);

/** GI issuer's private register of producers + credential openings. */
export const producers = issuer.table('producers', {
  id: uuid('id').primaryKey().defaultRandom(),
  producerCode: text('producer_code').notNull().unique(),
  product: text('product').notNull(),
  districtId: smallint('district_id').notNull(),
  landSizeAcres: numeric('land_size_acres', { precision: 6, scale: 2 }).notNull(),
  capacityG: bigint('capacity_g', { mode: 'number' }).notNull(),
  giEligible: boolean('gi_eligible').notNull(),
  smallholder: boolean('smallholder').notNull(),
  periodYear: smallint('period_year').notNull(),
  growerPhone: text('grower_phone').notNull(),
  growerPk: char('grower_pk', { length: 64 }).notNull(),
  // AES-GCM envelope written by DrizzleStore; never persisted as plaintext.
  credSalt: text('cred_salt').notNull(),
  credCommit: char('cred_commit', { length: 64 }).notNull().unique(),
  producerKey: char('producer_key', { length: 64 }).notNull().unique(),
  leafIndex: integer('leaf_index'),
  issuerId: text('issuer_id').notNull(),
  revoked: boolean('revoked').notNull().default(false),
  aiCheck: jsonb('ai_check'),
  midnightTx: text('midnight_tx'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [check('capacity_positive', sql`${t.capacityG} > 0`)]);

/** Collector's private delivery records. */
export const deliveries = collector.table('deliveries', {
  id: uuid('id').primaryKey().defaultRandom(),
  deliveryCode: text('delivery_code').notNull().unique(),
  producerCode: text('producer_code').notNull().references(() => producers.producerCode),
  collectorId: text('collector_id').notNull(),
  grams: bigint('grams', { mode: 'number' }).notNull(),
  deliveryDate: date('delivery_date', { mode: 'string' }).notNull(),
  status: text('status', { enum: ['pending', 'confirmed', 'rejected', 'recorded', 'transferred'] }).notNull(),
  deliverySecret: text('delivery_secret'),
  deliveryCommit: char('delivery_commit', { length: 64 }).unique(),
  leafIndex: integer('leaf_index'),
  midnightTx: text('midnight_tx'),
  failureCode: text('failure_code'),
  aiScore: numeric('ai_score', { precision: 4, scale: 3 }),
  aiFlags: jsonb('ai_flags').$type<AiFlag[]>().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check('grams_positive', sql`${t.grams} > 0`),
  index('deliveries_producer_status_idx').on(t.producerCode, t.status),
  index('deliveries_collector_date_idx').on(t.collectorId, t.deliveryDate),
]);

/** Running total per producer — the private value behind the on-chain totalCommit. */
export const producerTotals = collector.table('producer_totals', {
  producerCode: text('producer_code').primaryKey().references(() => producers.producerCode),
  totalG: bigint('total_g', { mode: 'number' }).notNull(),
  totalSalt: text('total_salt').notNull(),
  totalCommit: char('total_commit', { length: 64 }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Simulated SMS inbox/outbox. */
export const smsMessages = ops.table('sms_messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  phone: text('phone').notNull(),
  direction: text('direction', { enum: ['out', 'in'] }).notNull(),
  body: text('body').notNull(),
  deliveryId: uuid('delivery_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Idempotency ledger for every chain write. Result contains only adapter response fields (tx id/index). */
export const chainTxs = ops.table('chain_txs', {
  id: uuid('id').primaryKey().defaultRandom(),
  chain: text('chain', { enum: ['midnight', 'cardano'] }).notNull(),
  kind: text('kind').notNull(),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  status: text('status', { enum: ['submitted', 'confirmed', 'failed'] }).notNull(),
  txHash: text('tx_hash'),
  attempts: integer('attempts').notNull().default(0),
  lastError: text('last_error'),
  result: jsonb('result'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Anomaly and SMS-rejection alerts for GI issuers and admins (design §11.3). */
export const alerts = ops.table('alerts', {
  id: uuid('id').primaryKey().defaultRandom(),
  type: text('type').notNull(),
  targetKind: text('target_kind').notNull(),
  targetId: text('target_id').notNull(),
  score: numeric('score', { precision: 4, scale: 3 }).notNull(),
  reason: text('reason').notNull(),
  reviewed: boolean('reviewed').notNull().default(false),
  reviewedBy: text('reviewed_by'),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('alerts_reviewed_created_idx').on(t.reviewed, t.createdAt)]);

/** Simulated issuers. Public key is published on Cardano (iss.reg). */
export const issuers = issuer.table('issuers', {
  id: text('id').primaryKey(),
  role: text('role', { enum: ['gi', 'edb', 'slsi', 'dea'] }).notNull(),
  product: text('product').notNull(),
  name: text('name').notNull(),
  ed25519Pk: char('ed25519_pk', { length: 64 }).notNull(),
  // TODO(M2): move to the encrypted key store (design §6.1); never in the DB in real mode.
  status: text('status', { enum: ['active', 'suspended'] }).notNull().default('active'),
  cardanoTx: text('cardano_tx'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Certificates issued by simulated issuers. The PDF lives at document_path (./storage/<certId>.pdf). */
export const certificates = issuer.table('certificates', {
  certId: text('cert_id').primaryKey(),
  type: text('type', { enum: ['gi-mark-licence', 'pcc-mark', 'slsi-inspection'] }).notNull(),
  issuerId: text('issuer_id').notNull().references(() => issuers.id),
  holderId: text('holder_id').notNull(),
  product: text('product').notNull(),
  scopeKind: text('scope_kind', { enum: ['exporter', 'consignment'] }).notNull(),
  scopeBatchId: text('scope_batch_id'),
  validFrom: date('valid_from', { mode: 'string' }).notNull(),
  validUntil: date('valid_until', { mode: 'string' }).notNull(),
  documentPath: text('document_path'),
  documentSha256: char('document_sha256', { length: 64 }).notNull(),
  payloadSha256: char('payload_sha256', { length: 64 }).notNull(),
  signature: char('signature', { length: 128 }).notNull(),
  status: text('status', { enum: ['active', 'revoked', 'suspended'] }).notNull().default('active'),
  cardanoTx: text('cardano_tx'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('certificates_holder_idx').on(t.holderId)]);

export const exporter = pgSchema('exporter');

/** Exporters. Public key published on Cardano (exp.reg) so buyers can check batch signatures. */
export const exporters = exporter.table('exporters', {
  id: text('id').primaryKey(),
  ed25519Pk: char('ed25519_pk', { length: 64 }).notNull(),
  // TODO(M2): move to the encrypted key store.
  cardanoTx: text('cardano_tx'),
});

/** Deliveries bought from a collector. Real mode also copies the (encrypted) delivery opening. */
export const purchases = exporter.table('purchases', {
  deliveryId: uuid('delivery_id').primaryKey().references(() => deliveries.id),
  exporterId: text('exporter_id').notNull(),
  purchasedAt: timestamp('purchased_at', { withTimezone: true }).notNull().defaultNow(),
});

export const batches = exporter.table('batches', {
  id: text('id').primaryKey(),
  exporterId: text('exporter_id').notNull(),
  product: text('product').notNull(),
  weightG: bigint('weight_g', { mode: 'number' }).notNull(),
  destination: text('destination').notNull(),
  lossBp: integer('loss_bp').notNull(),
  status: text('status').notNull(),
  claims: jsonb('claims'),
  checks: jsonb('checks'),
  certResultsHash: char('cert_results_hash', { length: 64 }),
  batchIdHash: char('batch_id_hash', { length: 64 }).notNull().unique(),
  fingerprint: char('fingerprint', { length: 64 }),
  midnightTx: text('midnight_tx'),
  cardanoTx: text('cardano_tx'),
  failureCode: text('failure_code'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('batches_exporter_status_idx').on(t.exporterId, t.status)]);

/** Second, database-level guard against reuse: a delivery and a nullifier appear once, ever. */
export const batchDeliveries = exporter.table('batch_deliveries', {
  batchId: text('batch_id').notNull().references(() => batches.id),
  deliveryId: uuid('delivery_id').notNull().unique().references(() => deliveries.id),
  slot: smallint('slot').notNull(),
  nullifier: char('nullifier', { length: 64 }).unique(),
}, (t) => [primaryKey({ columns: [t.batchId, t.slot] }), check('slot_range', sql`${t.slot} between 0 and 9`)]);

export const batchCertificates = exporter.table('batch_certificates', {
  batchId: text('batch_id').notNull().references(() => batches.id),
  certId: text('cert_id').notNull().references(() => certificates.certId),
}, (t) => [primaryKey({ columns: [t.batchId, t.certId] })]);
