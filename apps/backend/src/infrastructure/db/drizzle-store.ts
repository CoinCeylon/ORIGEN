import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type {
  CertificateRow, DeliveryRow, IssuerRow, ProducerRow, SmsRow, Store, TotalRow,
} from '../../application/store';
import * as s from './schema';

export type Db = PgDatabase<PgQueryResultHKT, typeof s>;

const toProducer = (r: typeof s.producers.$inferSelect): ProducerRow => ({
  ...r,
  landSizeAcres: Number(r.landSizeAcres),
});

export class DrizzleStore implements Store {
  constructor(private readonly db: Db) {}

  async insertProducer(p: ProducerRow) {
    await this.db.insert(s.producers).values({ ...p, landSizeAcres: String(p.landSizeAcres) });
  }

  async findProducer(code: string) {
    const [r] = await this.db.select().from(s.producers).where(eq(s.producers.producerCode, code));
    return r ? toProducer(r) : null;
  }

  async findProducerByPhone(phone: string) {
    const [r] = await this.db.select().from(s.producers).where(eq(s.producers.growerPhone, phone));
    return r ? toProducer(r) : null;
  }

  async listProducers(issuerId: string) {
    const rows = await this.db.select().from(s.producers)
      .where(eq(s.producers.issuerId, issuerId)).orderBy(s.producers.createdAt);
    return rows.map(toProducer);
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

  async insertDelivery(d: Omit<DeliveryRow, 'id' | 'createdAt'>) {
    const [r] = await this.db.insert(s.deliveries).values(d).returning();
    return r as DeliveryRow;
  }

  async findDelivery(id: string) {
    const [r] = await this.db.select().from(s.deliveries).where(eq(s.deliveries.id, id));
    return (r as DeliveryRow | undefined) ?? null;
  }

  async latestPendingDelivery(producerCode: string) {
    const [r] = await this.db.select().from(s.deliveries)
      .where(and(eq(s.deliveries.producerCode, producerCode), eq(s.deliveries.status, 'pending')))
      .orderBy(desc(s.deliveries.createdAt)).limit(1);
    return (r as DeliveryRow | undefined) ?? null;
  }

  async updateDelivery(id: string, patch: Partial<Omit<DeliveryRow, 'id'>>) {
    await this.db.update(s.deliveries).set(patch).where(eq(s.deliveries.id, id));
  }

  async listDeliveries(collectorId: string) {
    const rows = await this.db.select().from(s.deliveries)
      .where(eq(s.deliveries.collectorId, collectorId)).orderBy(desc(s.deliveries.createdAt));
    return rows as DeliveryRow[];
  }

  async getTotal(producerCode: string) {
    const [r] = await this.db.select().from(s.producerTotals).where(eq(s.producerTotals.producerCode, producerCode));
    return r ? { producerCode: r.producerCode, totalG: r.totalG, totalSalt: r.totalSalt, totalCommit: r.totalCommit } : null;
  }

  async saveTotal(t: TotalRow) {
    await this.db.insert(s.producerTotals).values(t).onConflictDoUpdate({
      target: s.producerTotals.producerCode,
      set: { totalG: t.totalG, totalSalt: t.totalSalt, totalCommit: t.totalCommit, updatedAt: new Date() },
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

  async insertSms(m: Omit<SmsRow, 'id' | 'createdAt'>) {
    await this.db.insert(s.smsMessages).values(m);
  }

  async listSms(phone: string) {
    const rows = await this.db.select().from(s.smsMessages)
      .where(eq(s.smsMessages.phone, phone)).orderBy(s.smsMessages.createdAt);
    return rows as SmsRow[];
  }
}
