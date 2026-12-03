import { sql } from 'drizzle-orm';
import {
  bigint, boolean, char, check, date, index, integer, jsonb, numeric, pgSchema, smallint, text, timestamp, uuid,
} from 'drizzle-orm/pg-core';

/** One Postgres schema per simulated organisation (design §10.1). */
export const issuer = pgSchema('issuer');
export const collector = pgSchema('collector');
export const ops = pgSchema('ops');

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
  // TODO(M2): move to the encrypted key store; plaintext only while in mock mode.
  growerSecret: char('grower_secret', { length: 64 }).notNull(),
  credSalt: char('cred_salt', { length: 64 }).notNull(),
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
  // TODO(M2): encrypt at application level (AES-GCM) before storing.
  deliverySecret: char('delivery_secret', { length: 64 }),
  deliveryCommit: char('delivery_commit', { length: 64 }).unique(),
  leafIndex: integer('leaf_index'),
  midnightTx: text('midnight_tx'),
  failureCode: text('failure_code'),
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
  totalSalt: char('total_salt', { length: 64 }).notNull(),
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
