'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useProduct } from '@/lib/ProductContext';
import { useRulebook } from '@/lib/useRulebook';
import { CheckRow } from '@/components/CheckRow';
import { RoleGate } from '@/components/RoleGate';
import { Button, Card, EmptyState, ErrorText, Field, Input, LoadingState, Tx, focusRing, kg } from '@/components/ui';

const TIMELINE = ['validating', 'proving', 'midnight_recorded', 'publishing', 'published'] as const;
const LABEL: Record<string, string> = {
  validating: 'Checking rules', proving: 'Creating proof on Midnight', midnight_recorded: 'Midnight recorded',
  publishing: 'Publishing on Cardano', published: 'Published',
};
const DONE = new Set(['published', 'rejected', 'failed_proof', 'failed_publish']);

function Timeline({ status }: { status: string }) {
  const effectiveStatus = status === 'publish_retry' ? 'publishing' : status;
  const idx = TIMELINE.indexOf(effectiveStatus as (typeof TIMELINE)[number]);
  return (
    <ol className="flex flex-wrap gap-2 text-xs">
      {TIMELINE.map((s, i) => {
        const done = i < idx || status === 'published';
        const active = !done && i === idx;
        return (
          <li
            key={s}
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 ${
              done ? 'bg-leaf-100 text-leaf-700' : active ? 'animate-pulse bg-amber-100 text-amber-800' : 'bg-stone-100 text-stone-500'
            }`}
          >
            <span aria-hidden>{done ? '✓' : active ? '◷' : '•'}</span>
            <span>{LABEL[s]}</span>
          </li>
        );
      })}
    </ol>
  );
}

export default function ExporterPage() {
  const { product } = useProduct();
  const rulebook = useRulebook();
  const qc = useQueryClient();
  const available = useQuery({ queryKey: ['available'], queryFn: api.availableDeliveries });
  const certs = useQuery({ queryKey: ['held-certs'], queryFn: api.heldCertificates });
  const [picked, setPicked] = useState<string[]>([]);
  const [certIds, setCertIds] = useState<string[]>([]);
  const [batchId, setBatchId] = useState('CC-2026-001');
  const [weightKg, setWeightKg] = useState('');
  const [tracking, setTracking] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);

  const batch = useQuery({
    queryKey: ['batch', tracking], queryFn: () => api.batch(tracking!), enabled: !!tracking,
    refetchInterval: (q) => (q.state.data && DONE.has(q.state.data.status) ? false : 800),
  });

  const inputG = (available.data ?? []).filter((d) => picked.includes(d.deliveryId)).reduce((a, d) => a + d.grams, 0);
  const maxDeliveries = rulebook.data?.maxDeliveriesPerBatch ?? 0;
  const lossAllowanceBp = rulebook.data?.lossAllowanceBp ?? 0;
  const maxKg = Math.floor(inputG * (10_000 - lossAllowanceBp) / 10_000) / 1000;

  const submit = useMutation({
    mutationFn: async () => {
      await api.createBatch({ batchId, product, weightG: Math.round(Number(weightKg || maxKg) * 1000), destination: 'DE', deliveryIds: picked, certificateIds: certIds });
      await api.submitBatch(batchId);
      return batchId;
    },
    onSuccess: (id) => { setTracking(id); setPicked([]); qc.invalidateQueries({ queryKey: ['available'] }); },
  });

  useEffect(() => {
    const url = batch.data?.verifyUrl;
    if (url) QRCode.toDataURL(url, { width: 220, margin: 1 }).then(setQr);
    else setQr(null);
  }, [batch.data?.verifyUrl]);

  const toggle = (list: string[], set: (v: string[]) => void, id: string) =>
    set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  return (
    <RoleGate roles={['exporter']}>
      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <Card title={`1. Choose deliveries (max ${maxDeliveries})`}>
          {available.isLoading ? (
            <LoadingState label="Loading purchased deliveries…" />
          ) : available.error ? (
            <ErrorText error={available.error} />
          ) : available.data && available.data.length > 0 ? (
            <ul className="divide-y divide-stone-100 text-sm">
              {available.data.map((d) => (
                <li key={d.deliveryId} className="flex items-center gap-3 py-2">
                  <input
                    data-testid={`exporter-delivery-${d.deliveryCode}`}
                    type="checkbox"
                    className={`rounded ${focusRing}`}
                    checked={picked.includes(d.deliveryId)}
                    disabled={!rulebook.data || (!picked.includes(d.deliveryId) && picked.length >= maxDeliveries)}
                    onChange={() => toggle(picked, setPicked, d.deliveryId)}
                    aria-label={d.deliveryCode}
                  />
                  <span className="font-mono">{d.deliveryCode}</span>
                  <span className="ml-auto">{kg(d.grams)}</span>
                  <span className="text-xs text-stone-500">{d.date}</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState message="No purchased deliveries. Ask the collector to sell you some." />
          )}
          <p className="mt-3 text-sm text-stone-600">Inputs: <b>{kg(inputG)}</b> · Max export weight after {lossAllowanceBp / 100}% loss: <b>{maxKg} kg</b></p>
        </Card>

        <Card title="2. Attach certificates">
          <form onSubmit={(e) => { e.preventDefault(); if (picked.length && !submit.isPending) submit.mutate(); }} noValidate>
            {certs.isLoading ? (
              <LoadingState label="Loading certificates…" />
            ) : certs.error ? (
              <ErrorText error={certs.error} />
            ) : certs.data && certs.data.length > 0 ? (
              <ul className="space-y-2 text-sm">
                {certs.data.map((c) => (
                  <li key={c.certId} className="flex items-center gap-3">
                    <input
                      data-testid={`exporter-cert-${c.certId}`}
                      type="checkbox"
                      className={`rounded ${focusRing}`}
                      checked={certIds.includes(c.certId)}
                      onChange={() => toggle(certIds, setCertIds, c.certId)}
                      aria-label={c.certId}
                    />
                    <span className="font-mono">{c.certId}</span>
                    <span className="text-stone-600">{c.type}{c.scope.kind === 'consignment' ? ` · ${c.scope.batchId}` : ''}</span>
                    <span className="ml-auto text-xs text-stone-500">until {c.validUntil}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState message="No certificates issued to you yet." />
            )}
            <div className="mt-4 grid grid-cols-2 gap-3">
              <Field label="Batch ID"><Input data-testid="batch-id-input" value={batchId} onChange={(e) => setBatchId(e.target.value)} /></Field>
              <Field label="Export weight (kg)" hint={`Leave empty for ${maxKg} kg`}><Input data-testid="batch-weight-input" type="number" step="0.001" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} /></Field>
            </div>
            <Button data-testid="batch-submit" type="submit" className="mt-4 w-full" disabled={!rulebook.data || !picked.length || submit.isPending}>
              {submit.isPending ? 'Submitting batch…' : 'Build, prove and publish batch'}
            </Button>
          <ErrorText error={submit.error ?? rulebook.error} />
          </form>
        </Card>

        {tracking && (
          <div className="lg:col-span-2">
            {batch.isLoading ? (
              <Card title={`3. Batch ${tracking}`}><LoadingState label="Fetching batch status…" /></Card>
            ) : batch.error ? (
              <Card title={`3. Batch ${tracking}`}><ErrorText error={batch.error} /></Card>
            ) : batch.data ? (
              <div data-testid="batch-result" data-status={batch.data.status}>
                <Card title={`3. Batch ${batch.data.batchId}`} aside={<span className="text-sm text-stone-600">{batch.data.weightKg} kg · {batch.data.deliveries} deliveries</span>}>
                  {batch.data.status === 'rejected' || batch.data.status.startsWith('failed') ? (
                    <div data-testid="batch-rejected">
                      <p role="alert" className="mb-3 flex items-center gap-2 text-sm font-medium text-red-800">
                        <span aria-hidden>✕</span>
                        <span>Rejected before any proof was made ({batch.data.failureCode}). Deliveries were released.</span>
                      </p>
                      <ul className="space-y-2">{batch.data.checks?.filter((c) => c.state !== 'valid').map((c, i) => <CheckRow key={i} check={c} />)}</ul>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-start gap-6">
                      <div className="min-w-0 flex-1 space-y-3">
                        <div data-testid="batch-timeline"><Timeline status={batch.data.status} /></div>
                        <p className="text-sm">Midnight: <Tx id={batch.data.midnightTx} /> · Cardano: <Tx id={batch.data.cardanoTx} /></p>
                        {batch.data.verifyUrl && (
                          <Link data-testid="batch-verify-link" href={`/verify/${encodeURIComponent(batch.data.batchId)}`} className={`inline-block rounded text-sm font-medium text-bark-600 underline ${focusRing}`}>Open the buyer view →</Link>
                        )}
                      </div>
                      {qr && <img src={qr} alt={`QR code for ${batch.data.verifyUrl}`} className="rounded-lg border border-stone-200" width={180} height={180} />}
                    </div>
                  )}
                </Card>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </RoleGate>
  );
}
