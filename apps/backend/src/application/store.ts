import type { AiFlag, DeliveryStatus } from '@cop/shared';

/** Rows as the use cases see them. The Drizzle implementation maps tables to these. */
export type ProducerRow = {
  producerCode: string; product: string; districtId: number; landSizeAcres: number;
  capacityG: number; giEligible: boolean; smallholder: boolean; periodYear: number;
  growerPhone: string; growerPk: string; credSalt: string;
  credCommit: string; producerKey: string; leafIndex: number | null; issuerId: string;
  revoked: boolean; aiCheck: unknown; midnightTx: string | null;
};

export type DeliveryRow = {
  id: string; deliveryCode: string; producerCode: string; collectorId: string; grams: number;
  deliveryDate: string; status: DeliveryStatus; deliverySecret: string | null;
  deliveryCommit: string | null; leafIndex: number | null; midnightTx: string | null;
  failureCode: string | null; aiScore: number | null; aiFlags: AiFlag[]; createdAt: Date;
};

export type AlertRow = {
  id: string; type: string; targetKind: string; targetId: string;
  score: number; reason: string; reviewed: boolean;
  reviewedBy: string | null; reviewedAt: Date | null; createdAt: Date;
};

export type TotalRow = { producerCode: string; totalG: number; totalSalt: string; totalCommit: string };
export type SmsRow = { id: string; phone: string; direction: 'in' | 'out'; body: string; deliveryId: string | null; createdAt: Date };

export type IssuerRow = {
  id: string; role: 'gi' | 'edb' | 'slsi' | 'dea'; product: string; name: string;
  ed25519Pk: string; status: 'active' | 'suspended'; cardanoTx: string | null;
};

export type CertificateRow = {
  certId: string; type: 'gi-mark-licence' | 'pcc-mark' | 'slsi-inspection'; issuerId: string;
  holderId: string; product: string; scopeKind: 'exporter' | 'consignment'; scopeBatchId: string | null;
  validFrom: string; validUntil: string; documentPath: string | null; documentSha256: string; payloadSha256: string;
  signature: string; status: 'active' | 'revoked' | 'suspended'; cardanoTx: string | null;
};

/** A row of the public.chain_records cache: one Cardano record plus its trust checks. idx = chain order. */
export type CachedChainRecord = {
  txHash: string; idx: number; type: string; payload: import('./ports').RegistryRecord;
  signerOk: boolean; sigOk: boolean; blockTime: Date | null;
};

export type ExporterRow = { id: string; ed25519Pk: string; cardanoTx: string | null };

export type BatchRow = {
  id: string; exporterId: string; product: string; weightG: number; destination: string; lossBp: number;
  status: import('@cop/shared').BatchStatus; claims: unknown; checks: unknown; certResultsHash: string | null;
  batchIdHash: string; fingerprint: string | null; midnightTx: string | null; cardanoTx: string | null;
  failureCode: string | null;
};

/** Public aggregates for the dashboard (design §9.1): totals only, never per-producer rows. */
export type DashboardTotals = {
  capacityG: number; producerCount: number; provenG: number; publishedBatchCount: number; openAlertCount: number;
  byIssuer: { issuerId: string; credentialCount: number; revokedCount: number }[];
};

export type BatchLink = { deliveryId: string; slot: number; nullifier: string | null };

export type ChainTxRow = {
  id: string; chain: 'midnight' | 'cardano'; kind: string; idempotencyKey: string;
  status: 'submitted' | 'confirmed' | 'failed'; txHash: string | null; attempts: number;
  lastError: string | null; result: unknown; createdAt: Date; updatedAt: Date;
};

/** Repository port: everything the use cases need from the database. */
export interface Store {
  insertProducer(p: ProducerRow): Promise<void>;
  findProducer(code: string): Promise<ProducerRow | null>;
  findProducerByPhone(phone: string): Promise<ProducerRow | null>;
  listProducers(issuerId: string): Promise<ProducerRow[]>;
  /** Dashboard totals for one product: capacity of non-revoked producers, published batch weight, open alerts. */
  dashboardTotals(product: string): Promise<DashboardTotals>;

  /** Sum of grams in pending + confirmed + recorded + transferred deliveries. */
  openGrams(producerCode: string): Promise<number>;
  insertDelivery(
    d: Omit<DeliveryRow, 'id' | 'createdAt' | 'aiScore' | 'aiFlags'> & Partial<Pick<DeliveryRow, 'aiScore' | 'aiFlags'>>,
  ): Promise<DeliveryRow>;
  findDelivery(id: string): Promise<DeliveryRow | null>;
  latestPendingDelivery(producerCode: string): Promise<DeliveryRow | null>;
  updateDelivery(id: string, patch: Partial<Omit<DeliveryRow, 'id'>>): Promise<void>;
  listDeliveries(collectorId: string): Promise<DeliveryRow[]>;
  /** Non-rejected deliveries for one producer, oldest first (used to build priorDeliveries for AI scoring). */
  listProducerDeliveries(producerCode: string): Promise<DeliveryRow[]>;

  getTotal(producerCode: string): Promise<TotalRow | null>;
  saveTotal(t: TotalRow): Promise<void>;

  insertIssuer(i: IssuerRow): Promise<void>;
  findIssuer(id: string): Promise<IssuerRow | null>;
  updateIssuer(id: string, patch: Partial<Omit<IssuerRow, 'id'>>): Promise<void>;

  insertCertificate(c: CertificateRow): Promise<void>;
  findCertificate(certId: string): Promise<CertificateRow | null>;
  updateCertificate(certId: string, patch: Partial<Omit<CertificateRow, 'certId'>>): Promise<void>;
  listCertificatesByIssuer(issuerId: string): Promise<CertificateRow[]>;
  listCertificatesByHolder(holderId: string): Promise<CertificateRow[]>;
  countCertificates(): Promise<number>;

  updateProducer(code: string, patch: Partial<Omit<ProducerRow, 'producerCode'>>): Promise<void>;

  insertExporter(e: ExporterRow): Promise<void>;
  findExporter(id: string): Promise<ExporterRow | null>;

  insertPurchase(deliveryId: string, exporterId: string): Promise<void>;
  /** Exporter that bought this delivery, if any. */
  purchaser(deliveryId: string): Promise<string | null>;
  /** Purchased deliveries not yet in any batch. */
  availableDeliveries(exporterId: string): Promise<DeliveryRow[]>;

  insertBatch(b: BatchRow, deliveryIds: string[], certIds: string[]): Promise<void>;
  findBatch(id: string): Promise<BatchRow | null>;
  updateBatch(id: string, patch: Partial<Omit<BatchRow, 'id'>>): Promise<void>;
  batchLinks(batchId: string): Promise<BatchLink[]>;
  batchOfDelivery(deliveryId: string): Promise<string | null>;
  setNullifier(batchId: string, deliveryId: string, nullifier: string): Promise<void>;
  /** A rejected or failed batch gives its deliveries back. */
  releaseDeliveries(batchId: string): Promise<void>;
  batchCertificateIds(batchId: string): Promise<string[]>;

  /** Atomically claims a new/failed chain write. started=false means confirmed or already in progress. */
  beginChainTx(input: Pick<ChainTxRow, 'chain' | 'kind' | 'idempotencyKey'>): Promise<{ row: ChainTxRow; started: boolean }>;
  findChainTx(idempotencyKey: string): Promise<ChainTxRow | null>;
  updateChainTx(idempotencyKey: string, patch: Partial<Pick<ChainTxRow, 'status' | 'txHash' | 'lastError' | 'result'>>): Promise<void>;

  /** Makes the cache for these record types equal to `rows`: upserts them and deletes the rest, atomically. */
  replaceChainRecords(types: readonly string[], rows: CachedChainRecord[]): Promise<void>;
  /** Cached rows of these record types, in chain order. */
  listChainRecords(types: readonly string[]): Promise<CachedChainRecord[]>;

  insertSms(m: Omit<SmsRow, 'id' | 'createdAt'>): Promise<void>;
  listSms(phone: string): Promise<SmsRow[]>;

  insertAlert(a: Omit<AlertRow, 'id' | 'reviewed' | 'reviewedBy' | 'reviewedAt' | 'createdAt'>): Promise<AlertRow>;
  listAlerts(filter?: { reviewed?: boolean }): Promise<AlertRow[]>;
  reviewAlert(id: string, reviewerId: string): Promise<AlertRow | null>;
}
