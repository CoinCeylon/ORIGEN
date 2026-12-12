'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { CheckRow } from '@/components/CheckRow';
import { RoleGate } from '@/components/RoleGate';
import { Button, Card, ErrorText, Field, Input, Tx, kg } from '@/components/ui';

const TIMELINE = ['validating', 'proving', 'midnight_recorded', 'publishing', 'published'] as const;
const LABEL: Record<string, string> = {
  validating: 'Checking rules', proving: 'Creating proof on Midnight', midnight_recorded: 'Midnight recorded',
  publishing: 'Publishing on Cardano', published: 'Published',
};
const DONE = new Set(['published', 'rejected', 'failed_proof', 'failed_publish']);

function Timeline({ status }: { status: string }) {
  const idx = TIMELINE.indexOf(status as (typeof TIMELINE)[number]);
  return (
    <ol className="flex flex-wrap gap-2 text-xs">
      {TIMELINE.map((s, i) => (
        <li key={s} className={`rounded-full px-3 py-1 ${i < idx || status === 'published' ? 'bg-leaf-100 text-leaf-700' : i === idx ? 'animate-pulse bg-amber-100 text-amber-800' : 'bg-stone-100 text-stone-500'}`}>
          {i < idx || status === 'published' ? '✓ ' : ''}{LABEL[s]}
        </li>
      ))}
    </ol>
  );
}

export default function ExporterPage() {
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
  const maxKg = Math.floor(inputG * 0.95) / 1000;

  const submit = useMutation({
    mutationFn: async () => {
      await api.createBatch({ batchId, product: 'cinnamon', weightG: Math.round(Number(weightKg || maxKg) * 1000), destination: 'DE', deliveryIds: picked, certificateIds: certIds });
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
        <Card title="1. Choose deliveries (max 10)">
          <ul className="divide-y divide-stone-100 text-sm">
            {available.data?.map((d) => (
              <li key={d.deliveryId} className="flex items-center gap-3 py-2">
                <input data-testid={`exporter-delivery-${d.deliveryCode}`} type="checkbox" checked={picked.includes(d.deliveryId)} disabled={!picked.includes(d.deliveryId) && picked.length >= 10}
                  onChange={() => toggle(picked, setPicked, d.deliveryId)} aria-label={d.deliveryCode} />
                <span className="font-mono">{d.deliveryCode}</span>
                <span className="ml-auto">{kg(d.grams)}</span>
                <span className="text-xs text-stone-500">{d.date}</span>
              </li>
            ))}
          </ul>
          {available.data?.length === 0 && <p className="py-4 text-center text-sm text-stone-500">No purchased deliveries. Ask the collector to sell you some.</p>}
          <p className="mt-3 text-sm text-stone-600">Inputs: <b>{kg(inputG)}</b> · Max export weight after 5% loss: <b>{maxKg} kg</b></p>
        </Card>

        <Card title="2. Attach certificates">
          <ul className="space-y-2 text-sm">
            {certs.data?.map((c) => (
              <li key={c.certId} className="flex items-center gap-3">
                <input data-testid={`exporter-cert-${c.certId}`} type="checkbox" checked={certIds.includes(c.certId)} onChange={() => toggle(certIds, setCertIds, c.certId)} aria-label={c.certId} />
                <span className="font-mono">{c.certId}</span>
                <span className="text-stone-600">{c.type}{c.scope.kind === 'consignment' ? ` · ${c.scope.batchId}` : ''}</span>
                <span className="ml-auto text-xs text-stone-500">until {c.validUntil}</span>
              </li>
            ))}
          </ul>
          {certs.data?.length === 0 && <p className="text-sm text-stone-500">No certificates issued to you yet.</p>}
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Field label="Batch ID"><Input data-testid="batch-id-input" value={batchId} onChange={(e) => setBatchId(e.target.value)} /></Field>
            <Field label="Export weight (kg)" hint={`Leave empty for ${maxKg} kg`}><Input data-testid="batch-weight-input" type="number" step="0.001" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} /></Field>
          </div>
          <Button data-testid="batch-submit" className="mt-4 w-full" disabled={!picked.length || submit.isPending} onClick={() => submit.mutate()}>Build, prove and publish batch</Button>
          <ErrorText error={submit.error} />
        </Card>

        {tracking && batch.data && (
          <div data-testid="batch-result" data-status={batch.data.status} className="lg:col-span-2">
            <Card title={`3. Batch ${batch.data.batchId}`} aside={<span className="text-sm text-stone-600">{batch.data.weightKg} kg · {batch.data.deliveries} deliveries</span>}>
              {batch.data.status === 'rejected' || batch.data.status.startsWith('failed') ? (
                <div data-testid="batch-rejected">
                  <p className="mb-3 text-sm font-medium text-red-800">Rejected before any proof was made ({batch.data.failureCode}). Deliveries were released.</p>
                  <ul className="space-y-2">{batch.data.checks?.filter((c) => c.state !== 'valid').map((c, i) => <CheckRow key={i} check={c} />)}</ul>
                </div>
              ) : (
                <div className="flex flex-wrap items-start gap-6">
                  <div className="min-w-0 flex-1 space-y-3">
                    <div data-testid="batch-timeline"><Timeline status={batch.data.status} /></div>
                    <p className="text-sm">Midnight: <Tx id={batch.data.midnightTx} /> · Cardano: <Tx id={batch.data.cardanoTx} /></p>
                    {batch.data.verifyUrl && (
                      <Link data-testid="batch-verify-link" href={`/verify/${encodeURIComponent(batch.data.batchId)}`} className="inline-block text-sm font-medium text-bark-600 underline">Open the buyer view →</Link>
                    )}
                  </div>
                  {qr && <img src={qr} alt={`QR code for ${batch.data.verifyUrl}`} className="rounded-lg border border-stone-200" width={180} height={180} />}
                </div>
              )}
            </Card>
          </div>
        )}
      </div>
    </RoleGate>
  );
}
