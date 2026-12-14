'use client';
import type {
  AiFlag, Alert, BatchRequest, CheckResult, ProposeDeliveryRequest, ProposeDeliveryResponse,
  Dashboard, RegisterProducerRequest, Role, Rulebook, VerifyResult,
} from '@cop/shared';
import { getSession } from './session';

/** The one typed API client. Components never call fetch directly. */
const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
  }
}

async function request<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = getSession()?.token;
  const isForm = typeof FormData !== 'undefined' && init.body instanceof FormData;
  const res = await fetch(`${BASE}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      ...(init.body === undefined || isForm ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: init.body === undefined ? undefined : isForm ? init.body as FormData : JSON.stringify(init.body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const issues = Array.isArray(data.issues) ? `: ${data.issues.map((i: { path: string[]; message: string }) => `${i.path.join('.')} ${i.message}`).join(', ')}` : '';
    throw new ApiError(res.status, data.error ?? 'ERROR', (data.message ?? data.error ?? res.statusText) + issues);
  }
  return data as T;
}

export type Producer = {
  producerCode: string; product: string; districtId: number; landSizeAcres: number; capacityKg: number;
  giEligible: boolean; smallholder: boolean; revoked: boolean; growerPhone: string; midnightTx: string | null;
};
/** qrPayload is JSON {p: producerCode, n: card nonce}; the backend returns it once, at registration. */
export type RegisterProducerResponse = {
  producerCode: string; capacityKg: number; qrPayload: string; midnightTx: string;
  aiCheck: { ok: boolean; reasons: string[] };
};
export type Delivery = {
  id: string; deliveryCode: string; producerCode: string; grams: number; deliveryDate: string; status: string;
  midnightTx: string | null; failureCode: string | null;
  aiScore?: number | null; aiFlags?: AiFlag[];
};
export type Sms = { id: string; direction: 'in' | 'out'; body: string; createdAt: string };
export type CertificateView = {
  certId: string; type: string; issuerId: string; holderId: string; product: string;
  scope: { kind: 'exporter' } | { kind: 'consignment'; batchId: string };
  validFrom: string; validUntil: string; status: string; cardanoTx: string | null;
};
export type AvailableDelivery = { deliveryId: string; deliveryCode: string; grams: number; date: string };
export type BatchView = {
  batchId: string; status: string; weightKg: number; destination: string; failureCode: string | null;
  checks: CheckResult[] | null; midnightTx: string | null; cardanoTx: string | null; deliveries: number;
  verifyUrl: string | null;
};

export const api = {
  login: (role: Role, partyId: string) =>
    request<{ token: string }>('/demo/login', { method: 'POST', body: { role, partyId } }),
  health: () => request<{ ok: boolean; chain: { midnight: string; cardano: string } }>('/health'),
  rulebook: (product: string) => request<Rulebook>(`/rulebooks/${product}`),
  dashboard: (product: string) => request<Dashboard>(`/dashboard/${product}`),

  createIssuer: (body: { issuerId: string; role: string; name: string; product: string }) =>
    request<{ issuerId: string }>('/issuers', { method: 'POST', body }),

  producers: () => request<Producer[]>('/credentials'),
  registerProducer: (body: RegisterProducerRequest) =>
    request<RegisterProducerResponse>('/credentials', { method: 'POST', body }),
  revokeProducer: (code: string) => request(`/credentials/${encodeURIComponent(code)}/revoke`, { method: 'POST', body: {} }),

  deliveries: () => request<Delivery[]>('/deliveries'),
  proposeDelivery: (body: ProposeDeliveryRequest) =>
    request<ProposeDeliveryResponse>('/deliveries', { method: 'POST', body }),
  transfer: (deliveryIds: string[], exporterId: string) =>
    request<{ count: number }>('/deliveries/transfer', { method: 'POST', body: { deliveryIds, exporterId } }),

  alerts: (reviewed?: boolean) =>
    request<Alert[]>(reviewed === undefined ? '/alerts' : `/alerts?reviewed=${reviewed}`),
  reviewAlert: (id: string) =>
    request<Alert>(`/alerts/${encodeURIComponent(id)}/review`, { method: 'POST', body: {} }),

  sms: (phone: string) => request<Sms[]>(`/sms/${encodeURIComponent(phone)}`),
  smsReply: (phone: string, body: string) => request('/sms/inbound', { method: 'POST', body: { phone, body } }),

  issuedCertificates: () => request<CertificateView[]>('/certificates'),
  /** Multipart: the request fields plus the PDF as a `file` part. */
  issueCertificate: (body: FormData) => request<CertificateView>('/certificates', { method: 'POST', body }),
  setCertificateStatus: (id: string, status: string) =>
    request(`/certificates/${encodeURIComponent(id)}/status`, { method: 'POST', body: { status } }),

  heldCertificates: () => request<CertificateView[]>('/exporter/certificates'),
  availableDeliveries: () => request<AvailableDelivery[]>('/exporter/deliveries'),
  createBatch: (body: BatchRequest) => request<{ batchId: string }>('/batches', { method: 'POST', body }),
  submitBatch: (id: string) => request<{ status: string }>(`/batches/${encodeURIComponent(id)}/submit`, { method: 'POST', body: {} }),
  batch: (id: string) => request<BatchView>(`/batches/${encodeURIComponent(id)}`),

  verify: (batchId: string) => request<VerifyResult>(`/verify/${encodeURIComponent(batchId)}`),
};
