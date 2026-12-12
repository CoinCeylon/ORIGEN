'use client';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { overallResult, type CheckResult, type VerifyResult } from '@cop/shared';
import { api } from '@/lib/api';
import { CheckRow } from '@/components/CheckRow';
import { Card, EmptyState, ErrorText, LoadingState, TxLink } from '@/components/ui';

const OVERALL = {
  satisfied: { title: 'All checks passed', text: 'Origin, certificates and public record all verify.', cls: 'border-leaf-600 bg-leaf-50 text-leaf-700', icon: '✓' },
  not_satisfied: { title: 'Not verified', text: 'At least one check failed. See the details below.', cls: 'border-red-600 bg-red-50 text-red-800', icon: '✕' },
  manual_review: { title: 'Needs manual review', text: 'Some evidence is missing. Nothing failed outright.', cls: 'border-amber-500 bg-amber-50 text-amber-800', icon: '?' },
} as const;

const LAYERS: { key: CheckResult['layer']; title: string }[] = [
  { key: 'origin', title: 'Origin (private proof on Midnight)' },
  { key: 'certification', title: 'Certificates (fingerprints on Cardano)' },
  { key: 'batch', title: 'Public batch record' },
];

/**
 * Defense-in-depth UI rule (design §9.4 & §12.2): never show a green satisfied badge
 * if any individual check is not 'valid' or if no checks were returned.
 */
function safeOverall(result: VerifyResult): VerifyResult['overall'] {
  const fromChecks: VerifyResult['overall'] =
    result.checks.length === 0 ? 'manual_review' : overallResult(result.checks);
  if (result.overall === 'not_satisfied' || fromChecks === 'not_satisfied') return 'not_satisfied';
  if (result.overall === 'manual_review' || fromChecks === 'manual_review') return 'manual_review';
  return 'satisfied';
}

/** Public buyer portal. Shows only VerifyResult fields: no producers, weights per delivery or prices. */
export default function VerifyPage() {
  const batchId = decodeURIComponent(useParams<{ batchId: string }>().batchId);
  const q = useQuery({ queryKey: ['verify', batchId], queryFn: () => api.verify(batchId) });

  if (q.isLoading) {
    return (
      <div className="mx-auto max-w-2xl">
        <Card><LoadingState label={`Checking ${batchId} live on Midnight and Cardano…`} /></Card>
      </div>
    );
  }
  if (q.error) return <div className="mx-auto max-w-2xl"><ErrorText error={q.error} /></div>;
  if (!q.data) return <div className="mx-auto max-w-2xl"><Card><EmptyState message={`No verification record found for ${batchId}.`} /></Card></div>;

  const v = q.data;
  const overall = safeOverall(v);
  const o = OVERALL[overall];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div data-testid="verify-overall" data-overall={overall} className={`flex items-center gap-4 rounded-xl border-2 p-5 ${o.cls}`}>
        <span aria-hidden className="text-3xl">{o.icon}</span>
        <div>
          <h1 data-testid="verify-overall-title" className="text-xl font-semibold">{o.title}</h1>
          <p className="text-sm">{o.text}</p>
          <p className="mt-1 text-xs opacity-75">Batch {v.batchId} · checked {new Date(v.checkedAt).toLocaleString()}</p>
        </div>
      </div>

      <div data-testid="verify-claims">
        <Card title="What this shipment proves">
          <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-5">
            <div><dt className="text-stone-500">Weight</dt><dd className="font-medium">{(v.claims.weightG / 1000).toLocaleString()} kg</dd></div>
            <div><dt className="text-stone-500">GI districts</dt><dd className="font-medium">{v.claims.districts.length ? v.claims.districts.join(', ') : '—'}</dd></div>
            <div><dt className="text-stone-500">Producers</dt><dd className="font-medium">{v.claims.producerCount}</dd></div>
            <div><dt className="text-stone-500">Smallholders</dt><dd className="font-medium">{v.claims.smallholderShareBp / 100}%</dd></div>
            <div><dt className="text-stone-500">GI-backed</dt><dd className="font-medium">{v.claims.giBacked ? 'Yes' : 'No'}</dd></div>
          </dl>
        </Card>
      </div>

      {LAYERS.map((l) => {
        const checks = v.checks.filter((c) => c.layer === l.key);
        return checks.length ? (
          <Card key={l.key} title={l.title}>
            <ul className="space-y-2">{checks.map((c, i) => <CheckRow key={i} check={c} />)}</ul>
          </Card>
        ) : null;
      })}

      <Card title="Public records">
        <dl className="space-y-3 text-sm">
          <div>
            <dt className="text-stone-500">Cardano batch certificate (Preprod)</dt>
            <dd className="mt-0.5"><TxLink chain="cardano" id={v.cardanoTx} label="Cardano" /></dd>
          </div>
          <div>
            <dt className="text-stone-500">Midnight origin proof</dt>
            <dd className="mt-0.5"><TxLink chain="midnight" id={v.midnight.tx} label="Midnight" /></dd>
          </div>
          <div>
            <dt className="text-stone-500">Midnight contract</dt>
            <dd className="mt-0.5"><code className="break-all rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-700">{v.midnight.contract}</code></dd>
          </div>
        </dl>
        <p className="mt-3 text-xs text-stone-500">Anyone can re-check these records independently on the public chains.</p>
      </Card>
    </div>
  );
}
