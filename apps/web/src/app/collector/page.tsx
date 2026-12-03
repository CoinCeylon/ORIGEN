'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { RoleGate } from '@/components/RoleGate';
import { Badge, Button, Card, ErrorText, Field, Input, Tx, kg } from '@/components/ui';

const today = () => new Date().toISOString().slice(0, 10);

export default function CollectorPage() {
  const qc = useQueryClient();
  // Poll so the status moves pending -> confirmed -> recorded as the grower replies.
  const deliveries = useQuery({ queryKey: ['deliveries'], queryFn: api.deliveries, refetchInterval: 1500 });
  const [producerCode, setProducerCode] = useState('GL-0001');
  const [kgValue, setKg] = useState('150');
  const [selected, setSelected] = useState<string[]>([]);
  const [exporterId, setExporterId] = useState('EXP-SIM-01');

  const propose = useMutation({
    mutationFn: () => api.proposeDelivery({ producerCode, grams: Math.round(Number(kgValue) * 1000), date: today() }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['deliveries'] }),
  });
  const transfer = useMutation({
    mutationFn: () => api.transfer(selected, exporterId),
    onSuccess: () => { setSelected([]); qc.invalidateQueries({ queryKey: ['deliveries'] }); },
  });

  const submit = (e: FormEvent) => { e.preventDefault(); propose.mutate(); };
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return (
    <RoleGate roles={['collector']}>
      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <Card title="Record a delivery">
          <form onSubmit={submit} className="space-y-3">
            <Field label="Producer code" hint="In the field this comes from scanning the grower's QR card">
              <Input value={producerCode} onChange={(e) => setProducerCode(e.target.value)} />
            </Field>
            <Field label="Weight (kg of dried quills)"><Input type="number" step="0.001" value={kgValue} onChange={(e) => setKg(e.target.value)} /></Field>
            <Button type="submit" disabled={propose.isPending} className="w-full">Send to grower for confirmation</Button>
            {propose.data && (
              <p className="rounded-lg bg-leaf-50 px-3 py-2 text-sm text-leaf-700">
                {propose.data.deliveryCode} sent. Producer has {propose.data.remainingPct}% capacity left. Waiting for SMS reply.
              </p>
            )}
            <ErrorText error={propose.error} />
          </form>
        </Card>

        <Card title="Deliveries" aside={
          <div className="flex items-center gap-2">
            <Input value={exporterId} onChange={(e) => setExporterId(e.target.value)} style={{ width: 140 }} aria-label="Exporter" />
            <Button variant="ghost" disabled={!selected.length || transfer.isPending} onClick={() => transfer.mutate()}>
              Sell {selected.length || ''} to exporter
            </Button>
          </div>
        }>
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-stone-500">
              <tr><th /><th className="py-2">Code</th><th>Producer</th><th>Weight</th><th>Date</th><th>Status</th><th>Midnight</th></tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {deliveries.data?.map((d) => (
                <tr key={d.id}>
                  <td>{d.status === 'recorded' && <input type="checkbox" checked={selected.includes(d.id)} onChange={() => toggle(d.id)} aria-label={`Select ${d.deliveryCode}`} />}</td>
                  <td className="py-2 font-mono">{d.deliveryCode}</td>
                  <td className="font-mono">{d.producerCode}</td>
                  <td>{kg(d.grams)}</td>
                  <td>{d.deliveryDate}</td>
                  <td><Badge value={d.status} /></td>
                  <td><Tx id={d.midnightTx} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {deliveries.data?.length === 0 && <p className="py-6 text-center text-sm text-stone-500">No deliveries yet.</p>}
          <ErrorText error={transfer.error} />
        </Card>
      </div>
    </RoleGate>
  );
}
