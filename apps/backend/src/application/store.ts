import type { DeliveryStatus } from '@cop/shared';

/** Rows as the use cases see them. The Drizzle implementation maps tables to these. */
export type ProducerRow = {
  producerCode: string; product: string; districtId: number; landSizeAcres: number;
  capacityG: number; giEligible: boolean; smallholder: boolean; periodYear: number;
  growerPhone: string; growerPk: string; growerSecret: string; credSalt: string;
  credCommit: string; producerKey: string; leafIndex: number | null; issuerId: string;
  revoked: boolean; aiCheck: unknown; midnightTx: string | null;
};

export type DeliveryRow = {
  id: string; deliveryCode: string; producerCode: string; collectorId: string; grams: number;
  deliveryDate: string; status: DeliveryStatus; deliverySecret: string | null;
  deliveryCommit: string | null; leafIndex: number | null; midnightTx: string | null;
  failureCode: string | null; createdAt: Date;
};

export type TotalRow = { producerCode: string; totalG: number; totalSalt: string; totalCommit: string };
export type SmsRow = { id: string; phone: string; direction: 'in' | 'out'; body: string; deliveryId: string | null; createdAt: Date };

export type IssuerRow = {
  id: string; role: 'gi' | 'edb' | 'slsi' | 'dea'; product: string; name: string;
  ed25519Pk: string; ed25519Sk: string; status: 'active' | 'suspended'; cardanoTx: string | null;
};

export type CertificateRow = {
  certId: string; type: 'gi-mark-licence' | 'pcc-mark' | 'slsi-inspection'; issuerId: string;
  holderId: string; product: string; scopeKind: 'exporter' | 'consignment'; scopeBatchId: string | null;
  validFrom: string; validUntil: string; documentSha256: string; payloadSha256: string;
  signature: string; status: 'active' | 'revoked' | 'suspended'; cardanoTx: string | null;
};

/** Repository port: everything the use cases need from the database. */
export interface Store {
  insertProducer(p: ProducerRow): Promise<void>;
  findProducer(code: string): Promise<ProducerRow | null>;
  findProducerByPhone(phone: string): Promise<ProducerRow | null>;
  listProducers(issuerId: string): Promise<ProducerRow[]>;

  /** Sum of grams in pending + confirmed + recorded + transferred deliveries. */
  openGrams(producerCode: string): Promise<number>;
  insertDelivery(d: Omit<DeliveryRow, 'id' | 'createdAt'>): Promise<DeliveryRow>;
  findDelivery(id: string): Promise<DeliveryRow | null>;
  latestPendingDelivery(producerCode: string): Promise<DeliveryRow | null>;
  updateDelivery(id: string, patch: Partial<Omit<DeliveryRow, 'id'>>): Promise<void>;
  listDeliveries(collectorId: string): Promise<DeliveryRow[]>;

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

  insertSms(m: Omit<SmsRow, 'id' | 'createdAt'>): Promise<void>;
  listSms(phone: string): Promise<SmsRow[]>;
}
