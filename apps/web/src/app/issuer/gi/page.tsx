'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { RegisterProducerRequest } from '@cop/shared';
import { api, ApiError } from '@/lib/api';
import { useProduct } from '@/lib/ProductContext';
import { PRODUCTS } from '@/lib/products';
import { useRulebook } from '@/lib/useRulebook';
import { zodFormErrors } from '@/lib/forms';
import { focusRing } from '@/lib/styles';
import { DataTable } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { QrCard } from '@/components/QrCard';
import { RoleGate } from '@/components/RoleGate';
import { StatusBadge } from '@/components/StatusBadge';
import { Button, Card, EmptyState, ErrorText, Field, Input, LinkButton, LoadingState, Select, Tx } from '@/components/ui';
import { CapacityPanel, type ServerCheck } from './_components/CapacityPanel';
import { QrDialog, type PrintableCard } from './_components/QrDialog';

type FormIn = z.input<typeof RegisterProducerRequest>;

/** When the AI flags the claimed capacity, the issuer must give a reason before resubmitting (design §13.2). */
const WithOverride = RegisterProducerRequest.extend({
  overrideReason: z.string().trim().min(10, 'Explain the override in at least 10 characters'),
});

const DEFAULTS: FormIn = {
  producerCode: 'GL-0001', product: 'cinnamon', districtId: 0, landSizeAcres: 2, claimedCapacityKg: 400,
  growerPhone: '+94771234567', giEligible: true, overrideReason: '',
};

/** Display only: mirrors the backend rule in apps/backend/src/domain/capacity.ts (isSmallholder). The backend decides. */
const SMALLHOLDER_MAX_ACRES = 5;

export default function GiIssuerPage() {
  const { product } = useProduct();
  const productName = PRODUCTS.find((p) => p.id === product)?.name ?? product;
  const qc = useQueryClient();
  const rulebook = useRulebook();
  const producers = useQuery({ queryKey: ['producers'], queryFn: api.producers });
  const [card, setCard] = useState<PrintableCard | null>(null);
  // The last printed card stays mounted (hidden) so window.print() has something to print.
  const [printCard, setPrintCard] = useState<PrintableCard | null>(null);
  const [search, setSearch] = useState('');
  // Sticky: stays on while the issuer retries with an override, cleared on success.
  const [aiFlagged, setAiFlagged] = useState(false);
  const [serverCheck, setServerCheck] = useState<ServerCheck | null>(null);
  const district = (id: number) => rulebook.data?.districts.find((d) => d.id === id)?.name ?? String(id);

  const register = useMutation({
    mutationFn: ({ overrideReason, ...body }: RegisterProducerRequest) =>
      api.registerProducer({ ...body, product, ...(overrideReason?.trim() ? { overrideReason: overrideReason.trim() } : {}) }),
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'AI_REVIEW_REQUIRED') {
        setAiFlagged(true);
        setServerCheck({ ok: false, reasons: e.message.split('; ').filter(Boolean) });
      }
    },
    onSuccess: (res, body) => {
      setAiFlagged(false);
      setServerCheck(res.aiCheck);
      const printable = { producerCode: res.producerCode, payload: res.qrPayload, district: district(body.districtId), product: productName };
      setCard(printable);
      setPrintCard(printable);
      qc.invalidateQueries({ queryKey: ['producers'] });
    },
  });
  const revoke = useMutation({ mutationFn: api.revokeProducer, onSuccess: () => qc.invalidateQueries({ queryKey: ['producers'] }) });

  const schema = aiFlagged ? WithOverride : RegisterProducerRequest;
  const resolver = useMemo(() => zodResolver(schema, zodFormErrors), [schema]);
  const { register: field, handleSubmit, watch, formState: { errors } } = useForm<FormIn, unknown, RegisterProducerRequest>({
    resolver, defaultValues: { ...DEFAULTS, product, producerCode: product === 'pepper' ? 'MT-0001' : DEFAULTS.producerCode },
  });
  const num = { setValueAs: (v: string) => (v === '' ? Number.NaN : Number(v)) };
  const [districtId, acres, claimedKg] = watch(['districtId', 'landSizeAcres', 'claimedCapacityKg']);
  const smallholder = Number.isFinite(acres) && acres > 0 ? acres <= SMALLHOLDER_MAX_ACRES : null;

  const needle = search.trim().toLowerCase();
  const rows = (producers.data ?? []).filter((p) =>
    !needle || p.producerCode.toLowerCase().includes(needle) || district(p.districtId).toLowerCase().includes(needle));

  return (
    <RoleGate roles={['gi_issuer']}>
      <div className="space-y-5 print:hidden">
        <PageHeader title="Register a producer" description={`The ${productName} producer gets a private credential on Midnight and a QR card for deliveries.`} />

        <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
          <Card>
            <form onSubmit={handleSubmit((v) => register.mutate(v))} noValidate className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Producer code" error={errors.producerCode?.message}>
                  <Input data-testid="producer-code-input" {...field('producerCode')} autoComplete="off" />
                </Field>
                <Field label="Phone for SMS" hint="Never printed on the card." error={errors.growerPhone?.message}>
                  <Input data-testid="producer-phone-input" type="tel" autoComplete="off" {...field('growerPhone')} />
                </Field>
                <Field label="GI district" error={errors.districtId?.message}>
                  <Select data-testid="producer-district-select" {...field('districtId', num)}>
                    {rulebook.data?.districts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </Select>
                </Field>
                <Field label="Land size (acres)" error={errors.landSizeAcres?.message}>
                  <Input data-testid="producer-land-input" type="number" step="0.01" inputMode="decimal" {...field('landSizeAcres', num)} />
                </Field>
                <Field label="Claimed yearly capacity (kg)" error={errors.claimedCapacityKg?.message}>
                  <Input data-testid="producer-capacity-input" type="number" inputMode="numeric" {...field('claimedCapacityKg', num)} />
                </Field>
                <div className="text-sm">
                  <p className="mb-1 text-xs font-medium text-ink-2">Smallholder</p>
                  <p className="rounded-lg border border-line bg-paper px-3 py-2 text-ink-2" aria-live="polite">
                    {smallholder === null ? '—' : smallholder ? `Yes, ${SMALLHOLDER_MAX_ACRES} acres or less` : `No, more than ${SMALLHOLDER_MAX_ACRES} acres`}
                  </p>
                </div>
              </div>

              {aiFlagged && (
                <Field label="Override reason" hint="The AI flagged this capacity. Explain why it is correct to continue." error={errors.overrideReason?.message}>
                  <Input data-testid="producer-override-input" {...field('overrideReason')} autoFocus />
                </Field>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                <p className="text-xs text-muted">Takes about 30 seconds while the credential is proven.</p>
                <Button data-testid="register-producer-submit" type="submit" disabled={register.isPending}>
                  {register.isPending ? 'Recording on Midnight…' : aiFlagged ? 'Register with override' : 'Register producer'}
                </Button>
              </div>
              {register.data && (
                <p data-testid="register-producer-status" role="status" className="rounded-lg bg-leaf-soft px-3 py-2 text-sm text-leaf">
                  <span aria-hidden>✓ </span>Registered {register.data.producerCode} with {register.data.capacityKg} kg/year capacity. AI check: {register.data.aiCheck.ok ? 'OK' : 'overridden'}.
                </p>
              )}
              <ErrorText error={register.error} />
            </form>
          </Card>

          <CapacityPanel rulebook={rulebook.data} districtId={districtId} acres={acres} claimedKg={claimedKg} server={serverCheck} />
        </div>

        <Card title="Producers this season" aside={
          <label className="w-56">
            <span className="sr-only">Search producers by code or district</span>
            <Input type="search" placeholder="Search code or district" value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
        }>
          {producers.isLoading ? (
            <LoadingState label="Loading producers…" />
          ) : producers.error ? (
            <ErrorText error={producers.error} />
          ) : rows.length > 0 ? (
            <DataTable caption="Registered producers" columns={[
              { label: 'Code' }, { label: 'District' }, { label: 'Land', align: 'right' }, { label: 'Capacity', align: 'right' },
              { label: 'Smallholder' }, { label: 'Midnight' }, { label: 'Status' }, { label: <span className="sr-only">Actions</span> },
            ]}>
              {rows.map((p) => (
                <tr key={p.producerCode} data-testid={`producer-row-${p.producerCode}`}>
                  <td className="font-semibold">{p.producerCode}</td>
                  <td>{district(p.districtId)}</td>
                  <td className="text-right">{p.landSizeAcres} ac</td>
                  <td className="text-right">{p.capacityKg.toLocaleString()} kg</td>
                  <td>{p.smallholder ? 'Yes' : 'No'}</td>
                  <td><Tx id={p.midnightTx} /></td>
                  <td><StatusBadge value={p.revoked ? 'revoked' : 'active'} /></td>
                  <td className="space-x-3 whitespace-nowrap text-right">
                    <Link data-testid={`producer-phone-${p.producerCode}`} href={`/sms/${encodeURIComponent(p.growerPhone)}`}
                      className={`rounded text-xs text-ink-2 underline ${focusRing}`}>Phone</Link>
                    {!p.revoked && (
                      <LinkButton data-testid={`producer-revoke-${p.producerCode}`} tone="danger" disabled={revoke.isPending}
                        onClick={() => revoke.mutate(p.producerCode)} aria-label={`Revoke ${p.producerCode}`}>
                        Revoke
                      </LinkButton>
                    )}
                  </td>
                </tr>
              ))}
            </DataTable>
          ) : needle ? (
            <EmptyState message={`No producer matches "${search.trim()}".`} />
          ) : (
            <EmptyState message="No producers yet. Register one above to issue their credential." />
          )}
          <p className="mt-3 text-xs text-muted">QR cards are printed at registration. Reprinting needs the card nonce from the backend (follow-up).</p>
          <ErrorText error={revoke.error ?? rulebook.error} />
        </Card>
      </div>

      {card && <QrDialog card={card} onClose={() => setCard(null)} />}
      {/* Only the card is printed; the page, shell and dialog are print:hidden. */}
      {printCard && <div className="hidden print:block"><QrCard {...printCard} /></div>}
    </RoleGate>
  );
}
