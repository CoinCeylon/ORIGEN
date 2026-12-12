'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ProposeDeliveryRequest } from '@cop/shared';
import { api } from '@/lib/api';
import { zodFormErrors } from '@/lib/forms';
import { RoleGate } from '@/components/RoleGate';
import {
  AiFlagChips, Badge, Button, Card, EmptyState, ErrorText, Field, Input, LoadingState, Tx, focusRing, kg,
} from '@/components/ui';

const today = () => new Date().toISOString().slice(0, 10);

/**
 * People type kg; the API takes integer grams. The form schema is the shared request schema with
 * grams swapped for kg (max 3 decimals = whole grams). The payload is re-parsed with the shared schema.
 */
const DeliveryForm = ProposeDeliveryRequest.pick({ producerCode: true }).extend({
  kg: z.number().positive('Must be more than 0')
    .refine((v) => Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6, 'At most 3 decimals (whole grams)'),
});
type DeliveryForm = z.infer<typeof DeliveryForm>;
const toRequest = (f: DeliveryForm): ProposeDeliveryRequest =>
  ProposeDeliveryRequest.parse({ producerCode: f.producerCode.trim(), grams: Math.round(f.kg * 1000), date: today() });

function RemainingBar({ pct }: { pct: number }) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct * 10) / 10));
  const tone = clamped <= 5
    ? { bar: 'bg-red-600', text: 'text-red-800', icon: '!' }
    : clamped <= 25
      ? { bar: 'bg-amber-500', text: 'text-amber-800', icon: '⚠' }
      : { bar: 'bg-leaf-600', text: 'text-leaf-700', icon: '✓' };
  return (
    <div data-testid="delivery-remaining" className="mt-2 space-y-1">
      <div className={`flex items-center justify-between text-xs font-medium ${tone.text}`}>
        <span><span aria-hidden>{tone.icon} </span>Remaining producer capacity</span>
        <span>{clamped}%</span>
      </div>
      <div
        role="progressbar"
        aria-label="Remaining producer capacity"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-2 w-full overflow-hidden rounded-full bg-stone-200"
      >
        <div className={`h-full rounded-full transition-all ${tone.bar}`} style={{ width: `${clamped}%` }} />
      </div>
    </div>
  );
}

export default function CollectorPage() {
  const qc = useQueryClient();
  // Poll so the status moves pending -> confirmed -> recorded as the grower replies.
  const deliveries = useQuery({ queryKey: ['deliveries'], queryFn: api.deliveries, refetchInterval: 1500 });
  const { register: field, handleSubmit, formState: { errors } } = useForm<DeliveryForm>({
    resolver: zodResolver(DeliveryForm, zodFormErrors), defaultValues: { producerCode: 'GL-0001', kg: 150 },
  });
  const [selected, setSelected] = useState<string[]>([]);
  const [exporterId, setExporterId] = useState('EXP-SIM-01');

  const propose = useMutation({
    mutationFn: (f: DeliveryForm) => api.proposeDelivery(toRequest(f)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['deliveries'] }),
  });
  const transfer = useMutation({
    mutationFn: () => api.transfer(selected, exporterId),
    onSuccess: () => { setSelected([]); qc.invalidateQueries({ queryKey: ['deliveries'] }); },
  });

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return (
    <RoleGate roles={['collector']}>
      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        <Card title="Record a delivery">
          <form onSubmit={handleSubmit((f) => propose.mutate(f))} noValidate className="space-y-3">
            <Field label="Producer code" hint="In the field this comes from scanning the grower's QR card" error={errors.producerCode?.message}>
              <Input data-testid="delivery-producer-input" autoComplete="off" {...field('producerCode')} />
            </Field>
            <Field label="Weight (kg of dried quills)" error={errors.kg?.message}>
              <Input data-testid="delivery-kg-input" type="number" step="0.001" inputMode="decimal" {...field('kg', { setValueAs: (v: string) => (v === '' ? Number.NaN : Number(v)) })} />
            </Field>
            <Button data-testid="delivery-submit" type="submit" disabled={propose.isPending} className="w-full">
              {propose.isPending ? 'Sending confirmation SMS…' : 'Send to grower for confirmation'}
            </Button>
            {propose.data && (
              <div data-testid="delivery-status" role="status" className="rounded-lg border border-leaf-100 bg-leaf-50 px-3 py-2.5 text-sm text-leaf-700">
                <p>
                  <span aria-hidden>✓ </span>
                  {propose.data.deliveryCode ?? propose.data.deliveryId} sent. Producer has {propose.data.remainingPct}% capacity left. Waiting for SMS reply.
                </p>
                <RemainingBar pct={propose.data.remainingPct} />
                {propose.data.aiFlags && propose.data.aiFlags.length > 0 && (
                  <div data-testid="delivery-ai-flags" className="mt-2.5 space-y-1.5 border-t border-amber-200 pt-2">
                    <AiFlagChips flags={propose.data.aiFlags} />
                    <ul className="space-y-1 text-xs text-amber-900">
                      {propose.data.aiFlags.map((flag, i) => (
                        <li key={`${flag.type}-${i}`}>{flag.reason}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
            <ErrorText error={propose.error} />
          </form>
        </Card>

        <Card title="Deliveries" aside={
          <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (selected.length) transfer.mutate(); }}>
            <Input data-testid="transfer-exporter-input" value={exporterId} onChange={(e) => setExporterId(e.target.value)} style={{ width: 140 }} aria-label="Exporter" />
            <Button data-testid="transfer-submit" type="submit" variant="ghost" disabled={!selected.length || transfer.isPending}>
              {transfer.isPending ? 'Transferring…' : `Sell ${selected.length || ''} to exporter`}
            </Button>
          </form>
        }>
          {deliveries.isLoading ? (
            <LoadingState label="Loading deliveries…" />
          ) : deliveries.error ? (
            <ErrorText error={deliveries.error} />
          ) : deliveries.data && deliveries.data.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-stone-500">
                  <tr><th /><th className="py-2">Code</th><th>Producer</th><th>Weight</th><th>Date</th><th>AI</th><th>Status</th><th>Midnight</th></tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {deliveries.data.map((d) => (
                    <tr key={d.id} data-testid={`delivery-row-${d.deliveryCode}`}>
                      <td>
                        {d.status === 'recorded' && (
                          <input
                            data-testid={`delivery-select-${d.deliveryCode}`}
                            type="checkbox"
                            className={`rounded ${focusRing}`}
                            checked={selected.includes(d.id)}
                            onChange={() => toggle(d.id)}
                            aria-label={`Select ${d.deliveryCode}`}
                          />
                        )}
                      </td>
                      <td className="py-2 font-mono">{d.deliveryCode}</td>
                      <td className="font-mono">{d.producerCode}</td>
                      <td>{kg(d.grams)}</td>
                      <td>{d.deliveryDate}</td>
                      <td><AiFlagChips flags={d.aiFlags} showClean /></td>
                      <td><Badge value={d.status} /></td>
                      <td><Tx id={d.midnightTx} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState message="No deliveries yet. Record a delivery on the left to get started." />
          )}
          <ErrorText error={transfer.error} />
        </Card>
      </div>
    </RoleGate>
  );
}
