import { and, asc, desc, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type { AiFlag } from '@cop/shared';
import type {
  AlertRow, BatchLink, BatchRow, CachedChainRecord, CertificateRow, ChainTxRow, DeliveryRow, ExporterRow, IssuerRow, ProducerRow, SmsRow, Store, TotalRow,
} from '../../application/store';
import * as s from './schema';
import { decryptValue, encryptValue, type EncryptedValue } from '../keystore/crypto';

export type Db = PgDatabase<PgQueryResultHKT, typeof s>;

const decryptSecret = (raw: string, key: Uint8Array) => decryptValue(JSON.parse(raw) as EncryptedValue, key);
const encryptSecret = (value: string, key: Uint8Array) => JSON.stringify(encryptValue(value, key));
const toProducer = (r: typeof s.producers.$inferSelect, key: Uint8Array): ProducerRow => ({
  ...r,
  landSizeAcres: Number(r.landSizeAcres),
  credSalt: decryptSecret(r.credSalt, key),
});

const toDelivery = (r: typeof s.deliveries.$inferSelect, key: Uint8Array): DeliveryRow => ({
  ...r,
  deliverySecret: r.deliverySecret ? decryptSecret(r.deliverySecret, key) : null,
  aiScore: r.aiScore === null ? null : Number(r.aiScore),
  aiFlags: (r.aiFlags ?? []) as AiFlag[],
}) as DeliveryRow;

const toAlert = (r: typeof s.alerts.$inferSelect): AlertRow => ({
  ...r,
  score: Number(r.score),
});

export class DrizzleStore implements Store {
  constructor(private readonly db: Db, private readonly encryptionKey: Uint8Array) {
    if (encryptionKey.byteLength !== 32) throw new Error('Database secret encryption key must be 32 bytes');
  }

  async insertProducer(p: ProducerRow) {
    await this.db.insert(s.producers).values({
      ...p, landSizeAcres: String(p.landSizeAcres), credSalt: encryptSecret(p.credSalt, this.encryptionKey),
    });
  }

  async findProducer(code: string) {
    const [r] = await this.db.select().from(s.producers).where(eq(s.producers.producerCode, code));
    return r ? toProducer(r, this.encryptionKey) : null;
  }

  async findProducerByPhone(phone: string) {
    const [r] = await this.db.select().from(s.producers).where(eq(s.producers.growerPhone, phone));
    return r ? toProducer(r, this.encryptionKey) : null;
  }

  async listProducers(issuerId: string) {
    const rows = await this.db.select().from(s.producers)
      .where(eq(s.producers.issuerId, issuerId)).orderBy(s.producers.createdAt);
    return rows.map((r) => toProducer(r, this.encryptionKey));
  }

  async dashboardTotals(product: string) {
    const [prod] = await this.db.select({
      capacityG: sql<string>`coalesce(sum(${s.producers.capacityG}) filter (where not ${s.producers.revoked}), 0)`,
      producerCount: sql<string>`count(*) filter (where not ${s.producers.revoked})`,
    }).from(s.producers).where(eq(s.producers.product, product));
    const [bat] = await this.db.select({
      provenG: sql<string>`coalesce(sum(${s.batches.weightG}), 0)`,
      publishedBatchCount: sql<string>`count(*)`,
    }).from(s.batches).where(and(eq(s.batches.product, product), eq(s.batches.status, 'published')));
    const [al] = await this.db.select({ n: sql<string>`count(*)` }).from(s.alerts).where(eq(s.alerts.reviewed, false));
    const byIssuer = await this.db.select({
      issuerId: s.producers.issuerId,
      credentialCount: sql<string>`count(*)`,
      revokedCount: sql<string>`count(*) filter (where ${s.producers.revoked})`,
    }).from(s.producers).where(eq(s.producers.product, product))
      .groupBy(s.producers.issuerId).orderBy(asc(s.producers.issuerId));
    return {
      capacityG: Number(prod?.capacityG ?? 0), producerCount: Number(prod?.producerCount ?? 0),
      provenG: Number(bat?.provenG ?? 0), publishedBatchCount: Number(bat?.publishedBatchCount ?? 0),
      openAlertCount: Number(al?.n ?? 0),
      byIssuer: byIssuer.map((r) => ({ issuerId: r.issuerId, credentialCount: Number(r.credentialCount), revokedCount: Number(r.revokedCount) })),
    };
  }

  async openGrams(producerCode: string) {
    const [r] = await this.db
      .select({ total: sql<string>`coalesce(sum(${s.deliveries.grams}), 0)` })
      .from(s.deliveries)
      .where(and(
        eq(s.deliveries.producerCode, producerCode),
        inArray(s.deliveries.status, ['pending', 'confirmed', 'recorded', 'transferred']),
      ));
    return Number(r?.total ?? 0);
  }

  async insertDelivery(
    d: Omit<DeliveryRow, 'id' | 'createdAt' | 'aiScore' | 'aiFlags'> & Partial<Pick<DeliveryRow, 'aiScore' | 'aiFlags'>>,
  ) {
    const [r] = await this.db.insert(s.deliveries).values({
      ...d,
      deliverySecret: d.deliverySecret === null ? null : encryptSecret(d.deliverySecret, this.encryptionKey),
      aiScore: d.aiScore == null ? null : d.aiScore.toFixed(3),
      aiFlags: d.aiFlags ?? [],
    }).returning();
    return toDelivery(r!, this.encryptionKey);
  }

  async findDelivery(id: string) {
    const [r] = await this.db.select().from(s.deliveries).where(eq(s.deliveries.id, id));
    return r ? toDelivery(r, this.encryptionKey) : null;
  }

  async latestPendingDelivery(producerCode: string) {
    const [r] = await this.db.select().from(s.deliveries)
      .where(and(eq(s.deliveries.producerCode, producerCode), eq(s.deliveries.status, 'pending')))
      .orderBy(desc(s.deliveries.createdAt)).limit(1);
    return r ? toDelivery(r, this.encryptionKey) : null;
  }

  async updateDelivery(id: string, patch: Partial<Omit<DeliveryRow, 'id'>>) {
    const { aiScore, ...rest } = patch;
    await this.db.update(s.deliveries).set({
      ...rest,
      ...(aiScore === undefined ? {} : { aiScore: aiScore === null ? null : aiScore.toFixed(3) }),
      ...(patch.deliverySecret === undefined ? {} : {
        deliverySecret: patch.deliverySecret === null ? null : encryptSecret(patch.deliverySecret, this.encryptionKey),
      }),
    }).where(eq(s.deliveries.id, id));
  }

  async listDeliveries(collectorId: string) {
    const rows = await this.db.select().from(s.deliveries)
      .where(eq(s.deliveries.collectorId, collectorId)).orderBy(desc(s.deliveries.createdAt));
    return rows.map((r) => toDelivery(r, this.encryptionKey));
  }

  async listProducerDeliveries(producerCode: string) {
    const rows = await this.db.select().from(s.deliveries)
      .where(and(
        eq(s.deliveries.producerCode, producerCode),
        inArray(s.deliveries.status, ['pending', 'confirmed', 'recorded', 'transferred']),
      ))
      .orderBy(asc(s.deliveries.createdAt));
    return rows.map((r) => toDelivery(r, this.encryptionKey));
  }

  async getTotal(producerCode: string) {
    const [r] = await this.db.select().from(s.producerTotals).where(eq(s.producerTotals.producerCode, producerCode));
    return r ? { producerCode: r.producerCode, totalG: r.totalG, totalSalt: decryptSecret(r.totalSalt, this.encryptionKey), totalCommit: r.totalCommit } : null;
  }

  async saveTotal(t: TotalRow) {
    const encrypted = { ...t, totalSalt: encryptSecret(t.totalSalt, this.encryptionKey) };
    await this.db.insert(s.producerTotals).values(encrypted).onConflictDoUpdate({
      target: s.producerTotals.producerCode,
      set: { totalG: t.totalG, totalSalt: encrypted.totalSalt, totalCommit: t.totalCommit, updatedAt: new Date() },
    });
  }

  async insertIssuer(i: IssuerRow) {
    await this.db.insert(s.issuers).values(i);
  }

  async findIssuer(id: string) {
    const [r] = await this.db.select().from(s.issuers).where(eq(s.issuers.id, id));
    return (r as IssuerRow | undefined) ?? null;
  }

  async updateIssuer(id: string, patch: Partial<Omit<IssuerRow, 'id'>>) {
    await this.db.update(s.issuers).set(patch).where(eq(s.issuers.id, id));
  }

  async insertCertificate(c: CertificateRow) {
    await this.db.insert(s.certificates).values(c);
  }

  async findCertificate(certId: string) {
    const [r] = await this.db.select().from(s.certificates).where(eq(s.certificates.certId, certId));
    return (r as CertificateRow | undefined) ?? null;
  }

  async updateCertificate(certId: string, patch: Partial<Omit<CertificateRow, 'certId'>>) {
    await this.db.update(s.certificates).set(patch).where(eq(s.certificates.certId, certId));
  }

  async listCertificatesByIssuer(issuerId: string) {
    return (await this.db.select().from(s.certificates)
      .where(eq(s.certificates.issuerId, issuerId)).orderBy(s.certificates.createdAt)) as CertificateRow[];
  }

  async listCertificatesByHolder(holderId: string) {
    return (await this.db.select().from(s.certificates)
      .where(eq(s.certificates.holderId, holderId)).orderBy(s.certificates.createdAt)) as CertificateRow[];
  }

  async countCertificates() {
    const [r] = await this.db.select({ n: sql<string>`count(*)` }).from(s.certificates);
    return Number(r?.n ?? 0);
  }

  async updateProducer(code: string, patch: Partial<Omit<ProducerRow, 'producerCode'>>) {
    const { landSizeAcres, ...rest } = patch;
    const encrypted = rest.credSalt === undefined ? rest : { ...rest, credSalt: encryptSecret(rest.credSalt, this.encryptionKey) };
    await this.db.update(s.producers)
      .set({ ...encrypted, ...(landSizeAcres === undefined ? {} : { landSizeAcres: String(landSizeAcres) }) })
      .where(eq(s.producers.producerCode, code));
  }

  async insertExporter(e: ExporterRow) {
    await this.db.insert(s.exporters).values(e);
  }

  async findExporter(id: string) {
    const [r] = await this.db.select().from(s.exporters).where(eq(s.exporters.id, id));
    return r ?? null;
  }

  async insertPurchase(deliveryId: string, exporterId: string) {
    await this.db.insert(s.purchases).values({ deliveryId, exporterId });
  }

  async purchaser(deliveryId: string) {
    const [r] = await this.db.select().from(s.purchases).where(eq(s.purchases.deliveryId, deliveryId));
    return r?.exporterId ?? null;
  }

  async availableDeliveries(exporterId: string) {
    const rows = await this.db.select({ d: s.deliveries }).from(s.purchases)
      .innerJoin(s.deliveries, eq(s.deliveries.id, s.purchases.deliveryId))
      .leftJoin(s.batchDeliveries, eq(s.batchDeliveries.deliveryId, s.purchases.deliveryId))
      .where(and(eq(s.purchases.exporterId, exporterId), isNull(s.batchDeliveries.batchId)))
      .orderBy(asc(s.deliveries.createdAt));
    return rows.map((r) => toDelivery(r.d, this.encryptionKey));
  }

  async insertBatch(b: BatchRow, deliveryIds: string[], certIds: string[]) {
    await this.db.transaction(async (tx) => {
      await tx.insert(s.batches).values(b);
      if (deliveryIds.length) {
        await tx.insert(s.batchDeliveries).values(deliveryIds.map((deliveryId, slot) => ({ batchId: b.id, deliveryId, slot })));
      }
      if (certIds.length) await tx.insert(s.batchCertificates).values(certIds.map((certId) => ({ batchId: b.id, certId })));
    });
  }

  async findBatch(id: string) {
    const [r] = await this.db.select().from(s.batches).where(eq(s.batches.id, id));
    return (r as BatchRow | undefined) ?? null;
  }

  async updateBatch(id: string, patch: Partial<Omit<BatchRow, 'id'>>) {
    await this.db.update(s.batches).set({ ...patch, updatedAt: new Date() }).where(eq(s.batches.id, id));
  }

  async batchLinks(batchId: string): Promise<BatchLink[]> {
    return this.db.select({ deliveryId: s.batchDeliveries.deliveryId, slot: s.batchDeliveries.slot, nullifier: s.batchDeliveries.nullifier })
      .from(s.batchDeliveries).where(eq(s.batchDeliveries.batchId, batchId)).orderBy(asc(s.batchDeliveries.slot));
  }

  async batchOfDelivery(deliveryId: string) {
    const [r] = await this.db.select().from(s.batchDeliveries).where(eq(s.batchDeliveries.deliveryId, deliveryId));
    return r?.batchId ?? null;
  }

  async setNullifier(batchId: string, deliveryId: string, nullifier: string) {
    await this.db.update(s.batchDeliveries).set({ nullifier })
      .where(and(eq(s.batchDeliveries.batchId, batchId), eq(s.batchDeliveries.deliveryId, deliveryId)));
  }

  async releaseDeliveries(batchId: string) {
    await this.db.delete(s.batchDeliveries).where(eq(s.batchDeliveries.batchId, batchId));
  }

  async batchCertificateIds(batchId: string) {
    const rows = await this.db.select().from(s.batchCertificates).where(eq(s.batchCertificates.batchId, batchId));
    return rows.map((r) => r.certId);
  }

  async beginChainTx(input: Pick<ChainTxRow, 'chain' | 'kind' | 'idempotencyKey'>) {
    return this.db.transaction(async (tx) => {
      const now = new Date();
      const [inserted] = await tx.insert(s.chainTxs).values({
        ...input, status: 'submitted', attempts: 1, updatedAt: now,
      }).onConflictDoNothing({ target: s.chainTxs.idempotencyKey }).returning();
      if (inserted) return { row: inserted as ChainTxRow, started: true };

      const [existing] = await tx.select().from(s.chainTxs).where(eq(s.chainTxs.idempotencyKey, input.idempotencyKey));
      if (!existing) throw new Error(`Chain transaction ${input.idempotencyKey} disappeared while claiming it`);
      if (existing.status !== 'failed') return { row: existing as ChainTxRow, started: false };

      const [restarted] = await tx.update(s.chainTxs).set({
        status: 'submitted', attempts: sql`${s.chainTxs.attempts} + 1`, lastError: null, updatedAt: now,
      }).where(and(eq(s.chainTxs.idempotencyKey, input.idempotencyKey), eq(s.chainTxs.status, 'failed'))).returning();
      if (restarted) return { row: restarted as ChainTxRow, started: true };
      const [current] = await tx.select().from(s.chainTxs).where(eq(s.chainTxs.idempotencyKey, input.idempotencyKey));
      if (!current) throw new Error(`Chain transaction ${input.idempotencyKey} disappeared while claiming it`);
      return { row: current as ChainTxRow, started: false };
    });
  }

  async findChainTx(idempotencyKey: string) {
    const [row] = await this.db.select().from(s.chainTxs).where(eq(s.chainTxs.idempotencyKey, idempotencyKey));
    return (row as ChainTxRow | undefined) ?? null;
  }

  async updateChainTx(idempotencyKey: string, patch: Partial<Pick<ChainTxRow, 'status' | 'txHash' | 'lastError' | 'result'>>) {
    await this.db.update(s.chainTxs).set({ ...patch, updatedAt: new Date() })
      .where(eq(s.chainTxs.idempotencyKey, idempotencyKey));
  }

  async replaceChainRecords(types: readonly string[], rows: CachedChainRecord[]) {
    if (types.length === 0) return;
    // One timestamp stamps every row of this sync; an older row was not on chain this time.
    const syncedAt = new Date();
    await this.db.transaction(async (tx) => {
      for (const row of rows) {
        await tx.insert(s.chainRecords).values({ ...row, fetchedAt: syncedAt }).onConflictDoUpdate({
          target: [s.chainRecords.txHash, s.chainRecords.idx],
          set: { type: row.type, payload: row.payload, signerOk: row.signerOk, sigOk: row.sigOk, blockTime: row.blockTime, fetchedAt: syncedAt },
        });
      }
      await tx.delete(s.chainRecords)
        .where(and(inArray(s.chainRecords.type, [...types]), lt(s.chainRecords.fetchedAt, syncedAt)));
    });
  }

  async listChainRecords(types: readonly string[]) {
    if (types.length === 0) return [];
    return (await this.db.select({
      txHash: s.chainRecords.txHash, idx: s.chainRecords.idx, type: s.chainRecords.type, payload: s.chainRecords.payload,
      signerOk: s.chainRecords.signerOk, sigOk: s.chainRecords.sigOk, blockTime: s.chainRecords.blockTime,
    }).from(s.chainRecords)
      .where(inArray(s.chainRecords.type, [...types]))
      .orderBy(asc(s.chainRecords.idx))) as CachedChainRecord[];
  }

  async insertSms(m: Omit<SmsRow, 'id' | 'createdAt'>) {
    await this.db.insert(s.smsMessages).values(m);
  }

  async listSms(phone: string) {
    const rows = await this.db.select().from(s.smsMessages)
      .where(eq(s.smsMessages.phone, phone)).orderBy(s.smsMessages.createdAt);
    return rows as SmsRow[];
  }

  async insertAlert(a: Omit<AlertRow, 'id' | 'reviewed' | 'reviewedBy' | 'reviewedAt' | 'createdAt'>) {
    const [row] = await this.db.insert(s.alerts).values({
      ...a,
      score: a.score.toFixed(3),
    }).returning();
    return toAlert(row!);
  }

  async listAlerts(filter?: { reviewed?: boolean }) {
    const query = this.db.select().from(s.alerts);
    const rows = filter?.reviewed === undefined
      ? await query.orderBy(desc(s.alerts.createdAt))
      : await query.where(eq(s.alerts.reviewed, filter.reviewed)).orderBy(desc(s.alerts.createdAt));
    return rows.map(toAlert);
  }

  async reviewAlert(id: string, reviewerId: string) {
    const [row] = await this.db.update(s.alerts).set({
      reviewed: true,
      reviewedBy: reviewerId,
      reviewedAt: new Date(),
    }).where(eq(s.alerts.id, id)).returning();
    return row ? toAlert(row) : null;
  }
}
