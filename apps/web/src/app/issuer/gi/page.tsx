'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { RoleGate } from '@/components/RoleGate';
import { Badge, Button, Card, ErrorText, Field, Input, Select, Tx } from '@/components/ui';

const EMPTY = { producerCode: 'GL-0001', districtId: '0', landSizeAcres: '2', claimedCapacityKg: '400', growerPhone: '+94771234567', overrideReason: '' };

export default function GiIssuerPage() {
  const qc = useQueryClient();
  const rulebook = useQuery({ queryKey: ['rulebook', 'cinnamon'], queryFn: () => api.rulebook('cinnamon') });
  const producers = useQuery({ queryKey: ['producers'], queryFn: api.producers });
  const [form, setForm] = useState(EMPTY);
  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  const register = useMutation({
    mutationFn: () => api.registerProducer({
      producerCode: form.producerCode, product: 'cinnamon', districtId: Number(form.districtId),
      landSizeAcres: Number(form.landSizeAcres), claimedCapacityKg: Number(form.claimedCapacityKg),
      growerPhone: form.growerPhone, giEligible: true, ...(form.overrideReason ? { overrideReason: form.overrideReason } : {}),
    }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['producers'] }),
  });
  const revoke = useMutation({ mutationFn: api.revokeProducer, onSuccess: () => qc.invalidateQueries({ queryKey: ['producers'] }) });
  const aiFlagged = (register.error as { code?: string } | null)?.code === 'AI_REVIEW_REQUIRED';

  const submit = (e: FormEvent) => { e.preventDefault(); register.mutate(); };
  const district = (id: number) => rulebook.data?.districts.find((d) => d.id === id)?.name ?? id;

  return (
    <RoleGate roles={['gi_issuer']}>
      <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
        <Card title="Register a grower">
          <form onSubmit={submit} className="space-y-3">
            <Field label="Producer code"><Input value={form.producerCode} onChange={set('producerCode')} /></Field>
            <Field label="District (GI area)">
              <Select value={form.districtId} onChange={set('districtId')}>
                {rulebook.data?.districts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Land (acres)"><Input type="number" step="0.01" value={form.landSizeAcres} onChange={set('landSizeAcres')} /></Field>
              <Field label="Capacity (kg/year)"><Input type="number" value={form.claimedCapacityKg} onChange={set('claimedCapacityKg')} /></Field>
            </div>
            <Field label="Grower phone" hint="Receives the SMS confirmations"><Input value={form.growerPhone} onChange={set('growerPhone')} /></Field>
            {aiFlagged && (
              <Field label="Override reason" hint="The AI flagged this capacity. Explain why it is correct to continue.">
                <Input value={form.overrideReason} onChange={set('overrideReason')} />
              </Field>
            )}
            <Button type="submit" disabled={register.isPending} className="w-full">
              {register.isPending ? 'Recording on Midnight…' : 'Register grower'}
            </Button>
            {register.data && (
              <p className="rounded-lg bg-leaf-50 px-3 py-2 text-sm text-leaf-700">
                Registered {register.data.producerCode} with {register.data.capacityKg} kg/year capacity. AI check: {register.data.aiCheck.ok ? 'OK' : 'overridden'}.
              </p>
            )}
            <ErrorText error={register.error} />
          </form>
        </Card>

        <Card title="Registered growers">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-stone-500">
                <tr><th className="py-2">Code</th><th>District</th><th>Land</th><th>Capacity</th><th>Smallholder</th><th>Midnight</th><th>Status</th><th /></tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {producers.data?.map((p) => (
                  <tr key={p.producerCode}>
                    <td className="py-2 font-mono">{p.producerCode}</td>
                    <td>{district(p.districtId)}</td>
                    <td>{p.landSizeAcres} ac</td>
                    <td>{p.capacityKg} kg</td>
                    <td>{p.smallholder ? 'Yes' : 'No'}</td>
                    <td><Tx id={p.midnightTx} /></td>
                    <td><Badge value={p.revoked ? 'revoked' : 'active'} /></td>
                    <td className="space-x-2 whitespace-nowrap text-right">
                      <Link href={`/sms/${encodeURIComponent(p.growerPhone)}`} className="text-xs text-bark-600 underline">phone</Link>
                      {!p.revoked && <button onClick={() => revoke.mutate(p.producerCode)} className="text-xs text-red-700 underline">revoke</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {producers.data?.length === 0 && <p className="py-6 text-center text-sm text-stone-500">No growers yet.</p>}
          </div>
          <ErrorText error={producers.error ?? revoke.error} />
        </Card>
      </div>
    </RoleGate>
  );
}
