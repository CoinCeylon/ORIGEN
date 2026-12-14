'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ProposeDeliveryRequest } from '@cop/shared';
import { api, type Delivery } from '@/lib/api';
import { useProduct } from '@/lib/ProductContext';
import { zodFormErrors } from '@/lib/forms';
import { RoleGate } from '@/components/RoleGate';
import { QrScanner } from '@/components/QrScanner';
import {
  AiFlagChips, Badge, Button, Card, EmptyState, ErrorText, Field, Input, LoadingState, Tx, focusRing, kg,
} from '@/components/ui';

const today = () => new Date().toISOString().slice(0, 10);

/** People enter kilograms; the backend receives integer grams. */
const DeliveryForm = ProposeDeliveryRequest.pick({ producerCode: true }).extend({
  kg: z.number().positive('Must be more than 0')
    .refine((value) => Math.abs(value * 1000 - Math.round(value * 1000)) < 1e-6, 'At most 3 decimals (whole grams)'),
});
type DeliveryForm = z.infer<typeof DeliveryForm>;
const toRequest = (form: DeliveryForm): ProposeDeliveryRequest =>
  ProposeDeliveryRequest.parse({ producerCode: form.producerCode.trim(), grams: Math.round(form.kg * 1000), date: today() });

function RemainingBar({ pct }: { pct: number }) {
  const value = Math.max(0, Math.min(100, Math.round(pct * 10) / 10));
  const tone = value <= 5
    ? { bar: 'bg-red-600', text: 'text-red-800', icon: '!' }
    : value <= 25
      ? { bar: 'bg-amber-500', text: 'text-amber-800', icon: '⚠' }
      : { bar: 'bg-leaf-600', text: 'text-leaf-700', icon: '✓' };
  return (
    <div data-testid="delivery-remaining" className="mt-3 space-y-1">
      <div className={`flex items-center justify-between text-xs font-medium ${tone.text}`}>
        <span><span aria-hidden>{tone.icon} </span>Capacity remaining after this delivery</span>
        <span>{value}%</span>
      </div>
      <div role="progressbar" aria-label="Remaining producer capacity" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} className="h-2 w-full overflow-hidden rounded-full bg-stone-200">
        <div className={`h-full rounded-full transition-all ${tone.bar}`} style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}

function DeliveryRows({ rows, canTransfer, selected, toggle }: {
  rows: Delivery[];
  canTransfer: boolean;
  selected: string[];
  toggle: (id: string) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-stone-200 text-xs font-medium text-stone-500">
          <tr><th className="w-8 py-2"><span className="sr-only">Select</span></th><th className="py-2">Delivery</th><th className="py-2">Producer</th><th className="py-2 text-right">Weight</th><th className="py-2">Status</th></tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {rows.map((delivery) => (
            <tr key={delivery.id} data-testid={`delivery-row-${delivery.deliveryCode}`}>
              <td className="py-3">
                {canTransfer && delivery.status === 'recorded' && (
                  <input
                    data-testid={`delivery-select-${delivery.deliveryCode}`}
                    type="checkbox"
                    className={`rounded ${focusRing}`}
                    checked={selected.includes(delivery.id)}
                    onChange={() => toggle(delivery.id)}
                    aria-label={`Select ${delivery.deliveryCode}`}
                  />
                )}
              </td>
              <td className="py-3 font-mono">{delivery.deliveryCode}</td>
              <td className="font-mono text-stone-600">{delivery.producerCode}</td>
              <td className="text-right">{kg(delivery.grams)}</td>
              <td><Badge value={delivery.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function CollectorPage() {
  const { product } = useProduct();
  const qc = useQueryClient();
  const deliveries = useQuery({ queryKey: ['deliveries'], queryFn: api.deliveries, refetchInterval: 1500 });
  const { register: field, handleSubmit, setValue, formState: { errors } } = useForm<DeliveryForm>({
    resolver: zodResolver(DeliveryForm, zodFormErrors), defaultValues: { producerCode: product === 'pepper' ? 'MT-0001' : 'GL-0001', kg: 150 },
  });
  const [selected, setSelected] = useState<string[]>([]);
  const [exporterId, setExporterId] = useState('EXP-SIM-01');
  const [growerPhone, setGrowerPhone] = useState('');
  const [activeTab, setActiveTab] = useState<'waiting' | 'sell' | null>(null);
  const [focusDeliveryCode, setFocusDeliveryCode] = useState<string | null>(null);
  const [scanMessage, setScanMessage] = useState<string | null>(null);

  useEffect(() => {
    try {
      setFocusDeliveryCode(sessionStorage.getItem('cop.collector.last-delivery'));
    } catch {
      // Keep the status-based default when session storage is unavailable.
    }
  }, []);

  const propose = useMutation({
    mutationFn: (form: DeliveryForm) => api.proposeDelivery(toRequest(form)),
    onSuccess: (response) => {
      const code = response.deliveryCode ?? response.deliveryId;
      setFocusDeliveryCode(code);
      try {
        sessionStorage.setItem('cop.collector.last-delivery', code);
      } catch {
        // The delivery list remains available without this convenience.
      }
      qc.invalidateQueries({ queryKey: ['deliveries'] });
    },
  });
  const transfer = useMutation({
    mutationFn: () => api.transfer(selected, exporterId),
    onSuccess: () => { setSelected([]); qc.invalidateQueries({ queryKey: ['deliveries'] }); },
  });

  const sellRows = (deliveries.data ?? []).filter((delivery) => delivery.status === 'recorded' || delivery.status === 'transferred');
  const waitingRows = (deliveries.data ?? []).filter((delivery) => delivery.status !== 'transferred' && delivery.status !== 'recorded');
  const focusDelivery = deliveries.data?.find((delivery) => delivery.deliveryCode === focusDeliveryCode);
  const currentDelivery = focusDelivery ?? deliveries.data?.[0];
  const active = activeTab ?? (currentDelivery && (currentDelivery.status === 'recorded' || currentDelivery.status === 'transferred') ? 'sell' : 'waiting');
  const toggle = (id: string) => setSelected((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);

  const scanResult = (raw: string) => {
    try {
      const payload: unknown = JSON.parse(raw);
      if (payload && typeof payload === 'object' && 'p' in payload && typeof payload.p === 'string' && payload.p.trim()) {
        setValue('producerCode', payload.p.trim(), { shouldDirty: true, shouldValidate: true });
        setScanMessage(`Producer ${payload.p.trim()} added from QR.`);
        return true;
      }
    } catch {
      // QR cards contain JSON; unrecognized scans leave the manual entry available.
    }
    setScanMessage('That QR code is not a grower card. Enter the producer code below.');
    return false;
  };

  return (
    <RoleGate roles={['collector']}>
      <div className="mx-auto w-full max-w-[420px] space-y-5">
        <header className="rounded-xl bg-ink p-5 text-white">
          <p className="text-xs font-medium uppercase tracking-wide text-white/70">Southern Cinnamon Processors</p>
          <h1 className="mt-1 text-2xl font-semibold">Record a delivery</h1>
          <p className="mt-2 text-sm text-white/80">Scan the grower card, weigh the dried quills, and send a confirmation.</p>
        </header>

        <Card title="Scan producer QR card">
          <QrScanner onResult={scanResult} />
          {scanMessage && <p role="status" className="mt-3 text-sm text-stone-600">{scanMessage}</p>}
          <Field label="Or enter the producer code" error={errors.producerCode?.message}>
            <Input data-testid="delivery-producer-input" autoComplete="off" {...field('producerCode')} />
          </Field>
          <form onSubmit={handleSubmit((form) => propose.mutate(form))} noValidate className="mt-4 space-y-3">
            <Field label="Weight (kg of dried quills)" error={errors.kg?.message}>
              <Input data-testid="delivery-kg-input" type="number" step="0.001" inputMode="decimal" {...field('kg', { setValueAs: (value: string) => value === '' ? Number.NaN : Number(value) })} />
            </Field>
            <Field label="Grower phone for the demo" hint="Enter the grower’s phone to open the simulated SMS view beside this screen.">
              <Input type="tel" value={growerPhone} onChange={(event) => setGrowerPhone(event.target.value)} placeholder="+94 77 000 0142" />
            </Field>
            <Button data-testid="delivery-submit" type="submit" disabled={propose.isPending} className="w-full">
              {propose.isPending ? 'Sending confirmation…' : 'Send for grower confirmation'}
            </Button>
          </form>
          {propose.data && (
            <div data-testid="delivery-status" role="status" className="mt-4 rounded-lg border border-leaf-100 bg-leaf-50 px-3 py-3 text-sm text-leaf-700">
              <p><span aria-hidden>✓ </span>{propose.data.deliveryCode ?? propose.data.deliveryId} sent. Waiting for the grower’s reply.</p>
              <RemainingBar pct={propose.data.remainingPct} />
              {propose.data.aiFlags.length > 0 && (
                <div data-testid="delivery-ai-flags" className="mt-3 space-y-2 border-t border-amber-200 pt-3">
                  <AiFlagChips flags={propose.data.aiFlags} />
                  <ul className="space-y-1 text-xs text-amber-900">{propose.data.aiFlags.map((flag, index) => <li key={`${flag.type}-${index}`}>{flag.reason}</li>)}</ul>
                </div>
              )}
              {growerPhone.trim() && <Link href={`/sms/${encodeURIComponent(growerPhone.trim())}`} target="_blank" rel="noopener noreferrer" className={`mt-3 inline-block text-sm font-medium text-bark-600 underline ${focusRing}`}>Open grower’s phone in a new tab ↗</Link>}
            </div>
          )}
          <ErrorText error={propose.error} />
        </Card>

        <section aria-label="Delivery tasks">
          <div role="tablist" aria-label="Collector tasks" className="mb-3 grid grid-cols-2 rounded-lg bg-stone-100 p-1">
            <button type="button" role="tab" aria-selected={active === 'waiting'} onClick={() => setActiveTab('waiting')} className={`rounded-md px-3 py-2 text-sm font-medium ${active === 'waiting' ? 'bg-white text-ink shadow-sm' : 'text-stone-600'}`}>Waiting for the grower</button>
            <button type="button" role="tab" aria-selected={active === 'sell'} onClick={() => setActiveTab('sell')} className={`rounded-md px-3 py-2 text-sm font-medium ${active === 'sell' ? 'bg-white text-ink shadow-sm' : 'text-stone-600'}`}>Sell to exporter</button>
          </div>

          {active === 'waiting' ? (
            <Card title="Waiting for the grower">
              {deliveries.isLoading ? <LoadingState label="Loading delivery status…" /> : deliveries.error ? <ErrorText error={deliveries.error} /> : waitingRows.length ? (
                <>
                  <p className="mb-3 text-sm text-stone-600">SMS sent · waiting for confirmation. This list updates automatically.</p>
                  <DeliveryRows rows={waitingRows} canTransfer={false} selected={selected} toggle={toggle} />
                </>
              ) : <EmptyState message="No deliveries waiting for a reply." />}
            </Card>
          ) : (
            <Card title="Sell to exporter" aside={
              <form className="flex items-center gap-2" onSubmit={(event) => { event.preventDefault(); if (selected.length) transfer.mutate(); }}>
                <Input data-testid="transfer-exporter-input" value={exporterId} onChange={(event) => setExporterId(event.target.value)} className="max-w-28" aria-label="Exporter" />
                <Button data-testid="transfer-submit" type="submit" variant="ghost" disabled={!selected.length || transfer.isPending}>
                  {transfer.isPending ? 'Transferring…' : `Sell ${selected.length || ''} to exporter`}
                </Button>
              </form>
            }>
              {deliveries.isLoading ? <LoadingState label="Loading recorded deliveries…" /> : deliveries.error ? <ErrorText error={deliveries.error} /> : sellRows.length ? (
                <>
                  <p className="mb-3 text-sm text-stone-600">Select grower-confirmed deliveries to transfer to the exporter.</p>
                  <DeliveryRows rows={sellRows} canTransfer selected={selected} toggle={toggle} />
                </>
              ) : <EmptyState message="Confirmed deliveries will appear here, ready to sell." />}
              <ErrorText error={transfer.error} />
            </Card>
          )}
        </section>
      </div>
    </RoleGate>
  );
}
