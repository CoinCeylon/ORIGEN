'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { RegisterProducerRequest } from '@cop/shared';
import { api } from '@/lib/api';
import { useProduct } from '@/lib/ProductContext';
import { useRulebook } from '@/lib/useRulebook';
import { zodFormErrors } from '@/lib/forms';
import { RoleGate } from '@/components/RoleGate';
import { QrCard } from '@/components/QrCard';
import { Badge, Button, Card, EmptyState, ErrorText, Field, Input, LinkButton, LoadingState, Select, Tx } from '@/components/ui';

type FormIn = z.input<typeof RegisterProducerRequest>;

/** When the AI flags the claimed capacity, the issuer must give a reason before resubmitting (design §13.2). */
const WithOverride = RegisterProducerRequest.extend({
  overrideReason: z.string().trim().min(10, 'Explain the override in at least 10 characters'),
});

const DEFAULTS: FormIn = {
  producerCode: 'GL-0001', product: 'cinnamon', districtId: 0, landSizeAcres: 2, claimedCapacityKg: 400,
  growerPhone: '+94771234567', giEligible: true, overrideReason: '',
};

type PrintableCard = { producerCode: string; payload: string; district: string };

export default function GiIssuerPage() {
  const { product } = useProduct();
  const qc = useQueryClient();
  const rulebook = useRulebook();
  const producers = useQuery({ queryKey: ['producers'], queryFn: api.producers });
  const [card, setCard] = useState<PrintableCard | null>(null);
  // Sticky: stays on while the issuer retries with an override, cleared on success.
  const [aiFlagged, setAiFlagged] = useState(false);
  const district = (id: number) => rulebook.data?.districts.find((d) => d.id === id)?.name ?? String(id);

  const register = useMutation({
    mutationFn: ({ overrideReason, ...body }: RegisterProducerRequest) =>
      api.registerProducer({ ...body, product, ...(overrideReason?.trim() ? { overrideReason: overrideReason.trim() } : {}) }),
    onError: (e) => { if ((e as { code?: string }).code === 'AI_REVIEW_REQUIRED') setAiFlagged(true); },
    onSuccess: (res, body) => {
      setAiFlagged(false);
      setCard({ producerCode: res.producerCode, payload: res.qrPayload, district: district(body.districtId) });
      qc.invalidateQueries({ queryKey: ['producers'] });
    },
  });
  const revoke = useMutation({ mutationFn: api.revokeProducer, onSuccess: () => qc.invalidateQueries({ queryKey: ['producers'] }) });

  const schema = aiFlagged ? WithOverride : RegisterProducerRequest;
  const resolver = useMemo(() => zodResolver(schema, zodFormErrors), [schema]);
  const { register: field, handleSubmit, formState: { errors } } = useForm<FormIn, unknown, RegisterProducerRequest>({
    resolver, defaultValues: DEFAULTS,
  });
  const num = { setValueAs: (v: string) => (v === '' ? Number.NaN : Number(v)) };

  return (
    <RoleGate roles={['gi_issuer']}>
      <div className="grid gap-6 print:hidden lg:grid-cols-[380px_1fr]">
        <div className="space-y-6">
          <Card title="Register a grower">
            <form onSubmit={handleSubmit((v) => register.mutate(v))} noValidate className="space-y-3">
              <Field label="Producer code" error={errors.producerCode?.message}><Input data-testid="producer-code-input" {...field('producerCode')} autoComplete="off" /></Field>
              <Field label="District (GI area)" error={errors.districtId?.message}>
                <Select data-testid="producer-district-select" {...field('districtId', num)}>
                  {rulebook.data?.districts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Land (acres)" error={errors.landSizeAcres?.message}>
                  <Input data-testid="producer-land-input" type="number" step="0.01" inputMode="decimal" {...field('landSizeAcres', num)} />
                </Field>
                <Field label="Capacity (kg/year)" error={errors.claimedCapacityKg?.message}>
                  <Input data-testid="producer-capacity-input" type="number" inputMode="numeric" {...field('claimedCapacityKg', num)} />
                </Field>
              </div>
              <Field label="Grower phone" hint="Receives the SMS confirmations. Never printed on the card." error={errors.growerPhone?.message}>
                <Input data-testid="producer-phone-input" type="tel" autoComplete="off" {...field('growerPhone')} />
              </Field>
              {aiFlagged && (
                <Field label="Override reason" hint="The AI flagged this capacity. Explain why it is correct to continue." error={errors.overrideReason?.message}>
                  <Input data-testid="producer-override-input" {...field('overrideReason')} autoFocus />
                </Field>
              )}
              <Button data-testid="register-producer-submit" type="submit" disabled={register.isPending} className="w-full">
                {register.isPending ? 'Recording on Midnight…' : aiFlagged ? 'Register with override' : 'Register grower'}
              </Button>
              {register.data && (
                <p data-testid="register-producer-status" role="status" className="rounded-lg bg-leaf-50 px-3 py-2 text-sm text-leaf-700">
                  Registered {register.data.producerCode} with {register.data.capacityKg} kg/year capacity. AI check: {register.data.aiCheck.ok ? 'OK' : 'overridden'}.
                </p>
              )}
              <ErrorText error={register.error} />
            </form>
          </Card>

          {card && (
            <div data-testid="grower-qr-card">
              <Card title="Grower QR card" aside={<Button type="button" variant="ghost" onClick={() => window.print()}>Print QR card</Button>}>
                <QrCard {...card} />
                <p className="mt-3 text-xs text-stone-500">
                  Print it now: the card nonce is only shown once, at registration. The card holds the producer code and nonce only.
                </p>
              </Card>
            </div>
          )}
        </div>

        <Card title="Registered growers">
          {producers.isLoading ? (
            <LoadingState label="Loading registered growers…" />
          ) : producers.error ? (
            <ErrorText error={producers.error} />
          ) : producers.data && producers.data.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-stone-500">
                  <tr><th className="py-2">Code</th><th>District</th><th>Land</th><th>Capacity</th><th>Smallholder</th><th>Midnight</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {producers.data.map((p) => (
                    <tr key={p.producerCode} data-testid={`producer-row-${p.producerCode}`}>
                      <td className="py-2 font-mono">{p.producerCode}</td>
                      <td>{district(p.districtId)}</td>
                      <td>{p.landSizeAcres} ac</td>
                      <td>{p.capacityKg} kg</td>
                      <td>{p.smallholder ? 'Yes' : 'No'}</td>
                      <td><Tx id={p.midnightTx} /></td>
                      <td><Badge value={p.revoked ? 'revoked' : 'active'} /></td>
                      <td className="space-x-2 whitespace-nowrap text-right">
                        <Link data-testid={`producer-phone-${p.producerCode}`} href={`/sms/${encodeURIComponent(p.growerPhone)}`} className="rounded text-xs text-bark-600 underline">phone</Link>
                        {!p.revoked && (
                          <LinkButton data-testid={`producer-revoke-${p.producerCode}`} tone="danger" disabled={revoke.isPending} onClick={() => revoke.mutate(p.producerCode)} aria-label={`Revoke ${p.producerCode}`}>
                            revoke
                          </LinkButton>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState message="No growers yet. Register a grower on the left to issue their credential." />
          )}
          <p className="mt-3 text-xs text-stone-500">QR cards are printed at registration. Reprinting from this list needs the card nonce from the backend (follow-up).</p>
          <ErrorText error={revoke.error ?? rulebook.error} />
        </Card>
      </div>

      {/* Only the card is printed; everything else on the page (and the nav) is print:hidden. */}
      {card && <div className="hidden print:block"><QrCard {...card} /></div>}
    </RoleGate>
  );
}
