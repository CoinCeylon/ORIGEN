'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { REASON_TEXT, type CertificateRequirement, type ReasonCode } from '@cop/shared';
import { api } from '@/lib/api';
import { useProduct } from '@/lib/ProductContext';
import { useRulebook } from '@/lib/useRulebook';
import { CheckRow } from '@/components/CheckRow';
import { RoleGate } from '@/components/RoleGate';
import { Button, Card, EmptyState, ErrorText, Field, Input, LoadingState, Select, Tx, focusRing, kg } from '@/components/ui';

const TIMELINE = ['validating', 'proving', 'midnight_recorded', 'publishing', 'published'] as const;
const LABEL: Record<string, string> = {
  validating: 'Checking rules', proving: 'Creating proof on Midnight', midnight_recorded: 'Midnight recorded',
  publishing: 'Publishing on Cardano', published: 'Published',
};
const DONE = new Set(['published', 'rejected', 'failed_proof', 'failed_publish']);

function certificateName(type: string) {
  const names: Record<string, string> = {
    'gi-mark-licence': 'GI mark licence',
    'pcc-mark': 'PCC mark',
    'slsi-inspection': 'Consignment inspection',
  };
  return names[type] ?? type.replaceAll('-', ' ');
}

function requirementName(requirement: CertificateRequirement) {
  return requirement.anyOf.map(certificateName).join(' or ');
}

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
  const [batchId, setBatchId] = useState('');
  const [destination, setDestination] = useState('DE');
  const [weightKg, setWeightKg] = useState('');
  const [tracking, setTracking] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    setPicked([]);
    setCertIds([]);
  }, [product]);

  useEffect(() => {
    if (!batchId.trim() || !certs.data || !rulebook.data) return;
    setCertIds((selected) => selected.filter((certId) => {
      const certificate = certs.data?.find((item) => item.certId === certId && item.product === product);
      return !!certificate && rulebook.data!.requiredCertificates.some((requirement) => {
        if (!requirement.anyOf.includes(certificate.type as (typeof requirement.anyOf)[number])) return false;
        return requirement.scope === 'consignment'
          ? certificate.scope.kind === 'consignment' && certificate.scope.batchId === batchId
          : certificate.scope.kind === 'exporter';
      });
    }));
  }, [batchId, certs.data, product, rulebook.data]);

  const batch = useQuery({
    queryKey: ['batch', tracking], queryFn: () => api.batch(tracking!), enabled: !!tracking,
    refetchInterval: (q) => (q.state.data && DONE.has(q.state.data.status) ? false : 800),
  });

  const selectedDeliveries = (available.data ?? []).filter((d) => picked.includes(d.deliveryId));
  const inputG = selectedDeliveries.reduce((a, d) => a + d.grams, 0);
  const maxDeliveries = rulebook.data?.maxDeliveriesPerBatch ?? 0;
  const lossAllowanceBp = rulebook.data?.lossAllowanceBp ?? 0;
  const maxWeightG = Math.floor(inputG * (10_000 - lossAllowanceBp) / 10_000);
  const maxKg = maxWeightG / 1000;
  const requestedWeightG = Math.round(Number(weightKg || maxKg) * 1000);
  const weightTooHigh = !!weightKg && requestedWeightG > maxWeightG;
  const requirements = rulebook.data?.requiredCertificates ?? [];
  const productCertificates = (certs.data ?? []).filter((certificate) => certificate.product === product);

  const submit = useMutation({
    mutationFn: async () => {
      await api.createBatch({ batchId, product, weightG: requestedWeightG, destination, deliveryIds: picked, certificateIds: certIds });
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
      <div className="space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="mb-1 text-sm font-medium text-bark-600">Exporter · New batch</p>
            <h1 className="text-3xl font-semibold tracking-tight text-bark-800">New export batch</h1>
            <p className="mt-1 text-sm text-stone-600">Choose the deliveries and certificates that support this shipment.</p>
          </div>
          <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-medium text-stone-600">Simulated</span>
        </header>

        <form onSubmit={(e) => { e.preventDefault(); if (picked.length && !submit.isPending) submit.mutate(); }} noValidate>
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <div className="space-y-6">
              <Card title="Batch details">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Batch ID"><Input data-testid="batch-id-input" value={batchId} onChange={(e) => setBatchId(e.target.value)} placeholder="CC-2026-002" /></Field>
                  <Field label="Destination"><Select value={destination} onChange={(e) => setDestination(e.target.value)}><option value="DE">Hamburg, DE</option><option value="NL">Rotterdam, NL</option><option value="GB">London, UK</option></Select></Field>
                  <Field label="Export weight (kg)" hint={`Leave empty for ${maxKg} kg`}><Input data-testid="batch-weight-input" type="number" step="0.001" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} /></Field>
                </div>
              </Card>

              <Card title={`Deliveries (${picked.length} of up to ${maxDeliveries})`}>
                {available.isLoading ? (
                  <LoadingState label="Loading purchased deliveries…" />
                ) : available.error ? (
                  <ErrorText error={available.error} />
                ) : available.data && available.data.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-stone-200 text-xs font-medium text-stone-500">
                        <tr><th className="w-8 py-2"><span className="sr-only">Select</span></th><th className="py-2">Delivery</th><th className="py-2">Date</th><th className="py-2 text-right">Weight</th></tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {available.data.map((d) => (
                          <tr key={d.deliveryId}>
                            <td className="py-3">
                              <input
                                data-testid={`exporter-delivery-${d.deliveryCode}`}
                                type="checkbox"
                                className={`rounded ${focusRing}`}
                                checked={picked.includes(d.deliveryId)}
                                disabled={!rulebook.data || (!picked.includes(d.deliveryId) && picked.length >= maxDeliveries)}
                                onChange={() => toggle(picked, setPicked, d.deliveryId)}
                                aria-label={d.deliveryCode}
                              />
                            </td>
                            <td className="py-3 font-mono">{d.deliveryCode}</td>
                            <td className="py-3 text-stone-600">{d.date}</td>
                            <td className="py-3 text-right">{kg(d.grams)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <EmptyState message="No purchased deliveries. Ask the collector to sell you some." />
                )}
              </Card>
            </div>

            <div className="space-y-6">
              <Card title="Weight balance">
                <dl className="space-y-3 text-sm">
                  <div className="flex justify-between gap-3"><dt className="text-stone-600">Selected deliveries</dt><dd className="font-medium">{kg(inputG)}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-stone-600">Processing loss allowed ({lossAllowanceBp / 100}%)</dt><dd className="font-medium">− {kg(inputG - maxWeightG)}</dd></div>
                  <div className="flex justify-between gap-3 border-t border-stone-200 pt-3"><dt className="font-medium">Can back up to</dt><dd className="font-semibold">{kg(maxWeightG)}</dd></div>
                </dl>
                {weightTooHigh && <p role="status" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-800">{weightKg} kg is over the supported weight. Lower the weight or add a delivery.</p>}
                <p className="mt-3 text-xs text-stone-500">This is a guide. The proof checks the final weight when you publish.</p>
              </Card>

              <Card title="Required certificates">
                {certs.isLoading ? (
                  <LoadingState label="Loading certificates…" />
                ) : certs.error ? (
                  <ErrorText error={certs.error} />
                ) : requirements.length ? (
                  <div className="space-y-4">
                    {requirements.map((requirement, index) => {
                      const choices = productCertificates.filter((certificate) => requirement.anyOf.includes(certificate.type as (typeof requirement.anyOf)[number]));
                      return (
                        <fieldset key={`${requirement.issuerRole}-${index}`} className="rounded-lg border border-stone-200 p-3">
                          <legend className="px-1 text-sm font-medium text-stone-800">{requirementName(requirement)}</legend>
                          {choices.length ? (
                            <ul className="space-y-2">
                              {choices.map((certificate) => {
                                const scopeMatches = requirement.scope === 'consignment'
                                  ? certificate.scope.kind === 'consignment' && (!batchId.trim() || certificate.scope.batchId === batchId)
                                  : certificate.scope.kind === 'exporter';
                                const mismatchReason = requirement.scope === 'consignment' && certificate.scope.kind === 'consignment'
                                  ? batchId.trim() ? `Covers ${certificate.scope.batchId}, not this batch (${batchId})` : 'Enter a batch ID to confirm this inspection applies.'
                                  : requirement.scope === 'consignment' && certificate.scope.kind !== 'consignment'
                                    ? 'This requirement needs a consignment certificate'
                                    : requirement.scope === 'exporter' && certificate.scope.kind !== 'exporter'
                                      ? 'This requirement needs an exporter certificate'
                                      : undefined;
                                return (
                                  <li key={certificate.certId} className={`rounded-md p-2 text-sm ${scopeMatches ? 'bg-white' : 'bg-stone-100 text-stone-500'}`}>
                                    <label className="flex items-start gap-2">
                                      <input
                                        data-testid={`exporter-cert-${certificate.certId}`}
                                        type="checkbox"
                                        className={`mt-1 rounded ${focusRing}`}
                                        checked={certIds.includes(certificate.certId)}
                                        disabled={!scopeMatches}
                                        onChange={() => toggle(certIds, setCertIds, certificate.certId)}
                                        aria-label={certificate.certId}
                                      />
                                      <span className="min-w-0 flex-1">
                                        <span className="font-mono">{certificate.certId}</span>
                                        <span className="block text-xs">{certificateName(certificate.type)} · valid until {certificate.validUntil}</span>
                                        {mismatchReason && <span className="block text-xs">{mismatchReason}</span>}
                                      </span>
                                    </label>
                                  </li>
                                );
                              })}
                            </ul>
                          ) : <p className="text-sm text-stone-500">No matching certificate issued for this product yet.</p>}
                        </fieldset>
                      );
                    })}
                  </div>
                ) : (
                  <EmptyState message="This product has no required certificates." />
                )}
              </Card>

              <div className="flex flex-wrap justify-end gap-3">
                <Button data-testid="batch-submit" type="submit" disabled={!rulebook.data || !picked.length || submit.isPending}>
                  {submit.isPending ? 'Submitting batch…' : 'Prove and publish'}
                </Button>
                <ErrorText error={submit.error ?? rulebook.error} />
              </div>
            </div>
          </div>
        </form>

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
                        <span>Batch checks did not pass. Review the reason below, adjust the batch, and try again.</span>
                      </p>
                      {batch.data.failureCode && <p className="mb-2 text-sm text-red-800">{REASON_TEXT[batch.data.failureCode as ReasonCode] ?? 'The batch could not be accepted.'}</p>}
                      {batch.data.failureCode && <p className="mb-3 font-mono text-xs text-red-700">{batch.data.failureCode}</p>}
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
