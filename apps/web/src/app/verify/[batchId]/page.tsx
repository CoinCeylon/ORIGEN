'use client';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import type { ReactNode } from 'react';
import { overallResult, REASON_TEXT, type CheckResult, type VerifyResult } from '@cop/shared';
import { api, ApiError } from '@/lib/api';
import { useProduct } from '@/lib/ProductContext';
import { PRODUCTS } from '@/lib/products';
import { BatchCheckBox } from '@/components/BatchCheckBox';
import { CheckRow } from '@/components/CheckRow';
import { Seal, type SealTone } from '@/components/Seal';
import { ErrorText, LoadingState, TxLink } from '@/components/ui';

const OVERALL: Record<VerifyResult['overall'], { title: string; tone: SealTone; text: string; box: string }> = {
  satisfied: { title: 'Origin verified', tone: 'ok', text: 'text-leaf', box: '' },
  not_satisfied: { title: 'Not verified', tone: 'no', text: 'text-chili', box: 'border-chili/30 bg-chili-soft/60' },
  manual_review: { title: 'Needs manual review', tone: 'review', text: 'text-saffron-dark', box: 'border-saffron/40 bg-saffron-soft/70' },
};

const LAYERS: { key: CheckResult['layer']; title: string; sub: string; line: string }[] = [
  { key: 'origin', title: 'Origin', sub: 'private proof, Midnight', line: 'border-ink' },
  { key: 'certification', title: 'Certificates', sub: 'signed, Cardano', line: 'border-quill' },
  { key: 'batch', title: 'Public record', sub: 'both chains', line: 'border-leaf' },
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

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** One sentence under the headline: how many checks passed, and what went wrong if anything did. */
function summary(overall: VerifyResult['overall'], checks: CheckResult[]): string {
  const bad = checks.filter((c) => c.state !== 'valid');
  if (overall === 'satisfied') {
    return `All ${plural(checks.length, 'check')} passed. This batch is backed by grower-confirmed deliveries from registered GI producers, and its certificates are genuine and in force.`;
  }
  if (overall === 'manual_review') {
    if (checks.length === 0) return 'No checks could be run for this batch, so a person needs to review it.';
    return `Nothing failed, but ${plural(bad.length, 'check')} ${bad.length === 1 ? 'needs' : 'need'} more evidence before this batch can be verified.`;
  }
  const first = bad[0];
  const originStillValid = checks.some((c) => c.layer === 'origin') && checks.filter((c) => c.layer === 'origin').every((c) => c.state === 'valid');
  return [
    `${bad.length} of ${plural(checks.length, 'check')} failed.`,
    first ? REASON_TEXT[first.reasonCode] : '',
    originStillValid ? 'The origin proof itself is still valid.' : '',
  ].filter(Boolean).join(' ');
}

const isNotFound = (e: unknown) => e instanceof ApiError && e.status === 404;

/** Public buyer portal. Shows only VerifyResult fields: no producers, weights per delivery or prices. */
export default function VerifyPage() {
  const batchId = decodeURIComponent(useParams<{ batchId: string }>().batchId);
  const q = useQuery({ queryKey: ['verify', batchId], queryFn: () => api.verify(batchId) });
  const { product } = useProduct();
  const productName = PRODUCTS.find((p) => p.id === product)?.name ?? product;

  if (q.isLoading) {
    return <Doc><LoadingState label={`Checking ${batchId} live on Midnight and Cardano…`} /></Doc>;
  }
  if (isNotFound(q.error) || (!q.error && !q.data)) return <NotFound batchId={batchId} />;
  if (q.error || !q.data) {
    return (
      <Doc>
        <h1 className="font-display text-2xl font-semibold text-ink">Could not check batch {batchId}</h1>
        <ErrorText error={q.error} />
        <p className="mt-3 text-sm text-muted">Try again in a moment. If it keeps failing, the verification service may be down.</p>
      </Doc>
    );
  }

  const v = q.data;
  const overall = safeOverall(v);
  const o = OVERALL[overall];
  const bad = v.checks.filter((c) => c.state !== 'valid');
  const good = v.checks.filter((c) => c.state === 'valid');
  const checkedAt = new Date(v.checkedAt);

  return (
    <Doc>
      <div data-testid="verify-overall" data-overall={overall} className="flex flex-col items-start gap-6 sm:flex-row sm:items-center">
        <Seal tone={o.tone} product={productName} year={checkedAt.getFullYear()} batchId={v.batchId} size={148} />
        <div className="min-w-0">
          <p className="text-xs text-muted">Certificate of origin check for batch {v.batchId}</p>
          <h1 data-testid="verify-overall-title" className={`mt-1 font-display text-4xl font-semibold leading-tight ${o.text}`}>{o.title}</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-2">{summary(overall, v.checks)}</p>
          <p className="mt-2 text-xs text-muted">
            Checked live just now, {checkedAt.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
          </p>
        </div>
      </div>

      {bad.length > 0 && (
        <section aria-label="Checks that did not pass" className={`mt-6 rounded-[10px] border px-4 py-1 ${o.box}`}>
          <ul className="divide-y divide-line/70">{bad.map((c, i) => <CheckRow key={i} check={c} />)}</ul>
        </section>
      )}

      <dl data-testid="verify-claims" className="mt-6 grid grid-cols-2 overflow-hidden rounded-[10px] border border-line sm:grid-cols-5">
        <Claim label="Product" value={productName} />
        <Claim label="Weight" value={`${(v.claims.weightG / 1000).toLocaleString()} kg`} />
        <Claim label="GI districts" value={v.claims.districts.length ? v.claims.districts.join(', ') : '—'} />
        <Claim label="Producers" value={`${v.claims.producerCount}, ${v.claims.smallholderShareBp / 100}% smallholders`} />
        <Claim label="GI-backed" value={v.claims.giBacked ? 'Yes' : 'No'} />
      </dl>

      {bad.length === 0 ? (
        <Layers checks={v.checks} />
      ) : good.length > 0 ? (
        <details className="group mt-6">
          <summary className="cursor-pointer list-none text-sm text-muted">
            The other {plural(good.length, 'check')} passed.{' '}
            <span className="font-semibold text-ink">Show all checks <span aria-hidden className="inline-block transition group-open:rotate-180">▾</span></span>
          </summary>
          <Layers checks={good} />
        </details>
      ) : null}

      <footer className="mt-8 flex flex-col gap-3 border-t border-dashed border-line pt-4 text-xs text-muted lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-1.5">
          <p className="font-medium text-ink-2">Check it yourself:</p>
          <p className="flex flex-wrap items-center gap-2">Cardano <TxLink chain="cardano" id={v.cardanoTx} label="Cardano" /></p>
          <p className="flex flex-wrap items-center gap-2">Midnight <TxLink chain="midnight" id={v.midnight.tx} label="Midnight" /></p>
        </div>
        <p className="lg:max-w-xs lg:text-right">No grower names, phone numbers or delivery weights are ever shown or published.</p>
      </footer>
    </Doc>
  );
}

/** The white "document" card every state sits in. */
function Doc({ children }: { children: ReactNode }) {
  return <article className="mx-auto max-w-4xl rounded-[10px] border border-line bg-white p-6 sm:p-8">{children}</article>;
}

function Claim({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-b border-r border-line px-4 py-3 last:border-r-0 sm:border-b-0">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm font-semibold text-ink">{value}</dd>
    </div>
  );
}

/** Checks grouped by layer in three columns. Layers without checks are left out. */
function Layers({ checks }: { checks: CheckResult[] }) {
  return (
    <div className="mt-6 grid gap-6 md:grid-cols-3">
      {LAYERS.map((l) => {
        const rows = checks.filter((c) => c.layer === l.key);
        if (rows.length === 0) return null;
        return (
          <section key={l.key} aria-label={l.title}>
            <h2 className={`border-b-2 pb-1.5 ${l.line}`}>
              <span className="font-display text-base font-semibold text-ink">{l.title}</span>{' '}
              <span className="text-xs text-muted">{l.sub}</span>
            </h2>
            <ul className="divide-y divide-line">{rows.map((c, i) => <CheckRow key={i} check={c} />)}</ul>
          </section>
        );
      })}
    </div>
  );
}

function NotFound({ batchId }: { batchId: string }) {
  return (
    <Doc>
      <h1 className="font-display text-2xl font-semibold text-ink">No batch called {batchId}</h1>
      <p role="alert" className="mt-2 max-w-xl text-sm text-ink-2">
        There is no published record with this ID on Cardano. Check the ID on the label, or scan the QR code again.
      </p>
      <div className="mt-4 max-w-md">
        <BatchCheckBox key={batchId} initial={batchId} submitLabel="Check again" />
      </div>
    </Doc>
  );
}
