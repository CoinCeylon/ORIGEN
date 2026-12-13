'use client';
import {
  cloneElement, isValidElement, useId,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactElement, type ReactNode, type SelectHTMLAttributes,
} from 'react';
import type { AiFlag } from '@cop/shared';
import { explorerTxUrl, isMockTx, type Chain } from '@/lib/explorer';
import { StatusBadge } from './StatusBadge';

export function Card({ title, children, aside }: { title?: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="rounded-[10px] border border-line bg-white p-[18px]">
      {(title || aside) && (
        <div className="mb-4 flex items-center justify-between gap-4">
          {title && <h2 className="font-display text-base font-semibold text-ink">{title}</h2>}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

export function Button({ variant = 'primary', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'publish' | 'ghost' | 'danger' }) {
  const styles = {
    primary: 'bg-ink text-white hover:bg-ink-2 disabled:bg-stone-300',
    publish: 'bg-quill text-white hover:bg-quill-dark disabled:bg-stone-300',
    ghost: 'border border-line bg-white text-ink hover:bg-paper disabled:text-stone-400',
    danger: 'border border-chili/40 bg-white text-chili hover:bg-chili-soft',
  }[variant];
  return <button className={`rounded-lg px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed ${focusRing} ${styles} ${className}`} {...props} />;
}

/** Small underlined action inside tables (revoke, print, …). Always a real button so it is keyboard reachable. */
export function LinkButton({ tone = 'brand', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'brand' | 'danger' }) {
  const color = tone === 'danger' ? 'text-chili' : 'text-ink-2';
  return <button type="button" className={`rounded text-xs underline ${color} ${focusRing} ${className}`} {...props} />;
}

/**
 * Label + one control + hint + field error. The control gets aria-invalid and aria-describedby
 * pointing at the hint/error so screen readers announce them.
 */
export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;
  const control = isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, { 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy })
    : children;
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-xs font-medium text-ink-2">{label}</span>
      {control}
      {error && <span id={errorId} className="mt-1 block text-xs font-medium text-chili"><span aria-hidden>✕ </span>{error}</span>}
      {hint && <span id={hintId} className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

/** Visible keyboard focus for every interactive element (design §12.2). */
export const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-quill';

const inputCls = 'w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink placeholder:text-muted/70 aria-invalid:border-chili focus-visible:border-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/25';

export const Input = (props: InputHTMLAttributes<HTMLInputElement>) => <input className={inputCls} {...props} />;
export const Select = (props: SelectHTMLAttributes<HTMLSelectElement>) => <select className={inputCls} {...props} />;

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  const e = error as { code?: string; message?: string };
  return (
    <p role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-chili/30 bg-chili-soft px-3 py-2 text-sm text-chili">
      <span aria-hidden className="font-semibold">✕</span>
      <span>
        {e.code && <span className="mr-2 font-mono text-xs font-semibold">{e.code}</span>}
        {e.message ?? String(error)}
      </span>
    </p>
  );
}

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <p role="status" className="flex items-center justify-center gap-2 py-6 text-sm text-muted">
      <span aria-hidden className="inline-block animate-spin">◌</span>
      <span>{label}</span>
    </p>
  );
}

export function EmptyState({ message }: { message: string }) {
  return (
    <p className="flex items-center justify-center gap-2 py-6 text-center text-sm text-muted">
      <span aria-hidden>○</span>
      <span>{message}</span>
    </p>
  );
}

/** Kept for existing pages; new code imports StatusBadge directly. */
export const Badge = StatusBadge;

const FLAG_LABELS: Record<string, string> = {
  off_season: 'Off-season',
  spike: 'Volume spike',
  at_limit: 'Near capacity',
  capacity_range: 'Over capacity',
  grower_rejected: 'Grower rejected',
};

/** Advisory AI anomaly chips (colour + icon + text). Never indicates invalidity on its own. */
export function AiFlagChips({ flags, showClean = false }: { flags?: AiFlag[]; showClean?: boolean }) {
  if (!flags || flags.length === 0) {
    if (!showClean) return null;
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-leaf-soft px-2.5 py-0.5 text-xs font-semibold text-leaf">
        <span aria-hidden>✓</span>
        <span>Clear</span>
      </span>
    );
  }
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="AI flags">
      {flags.map((flag, i) => (
        <li
          key={`${flag.type}-${i}`}
          title={flag.reason}
          className="inline-flex items-center gap-1 rounded-full bg-saffron-soft px-2.5 py-0.5 text-xs font-semibold text-saffron-dark"
        >
          <span aria-hidden>⚠</span>
          <span>{FLAG_LABELS[flag.type] ?? flag.type.replace(/_/g, ' ')}</span>
        </li>
      ))}
    </ul>
  );
}

/** Short chain transaction reference. Mock ids start with mn_ (Midnight) or ada_ (Cardano). */
export function Tx({ id }: { id: string | null | undefined }) {
  if (!id) return <span className="text-muted">—</span>;
  return <code className="rounded bg-paper px-1.5 py-0.5 font-mono text-xs text-ink-2" title={id}>{id.slice(0, 14)}…</code>;
}

export const kg = (grams: number) => `${(grams / 1000).toLocaleString()} kg`;

/**
 * Full transaction id with an explorer link when one is configured (lib/explorer.ts).
 * Mock ids are labelled so a demo never pretends to link to a real chain.
 */
export function TxLink({ chain, id, label }: { chain: Chain; id: string | null | undefined; label: string }) {
  if (!id) return <span className="text-muted">—</span>;
  const url = explorerTxUrl(chain, id);
  const code = <code className="break-all rounded bg-paper px-1.5 py-0.5 font-mono text-xs text-ink-2">{id}</code>;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer" className={`underline decoration-line hover:decoration-quill ${focusRing}`}
          aria-label={`${label} transaction ${id} (opens explorer in a new tab)`}>
          {code} <span aria-hidden className="text-xs text-quill">↗</span>
        </a>
      ) : code}
      {isMockTx(chain, id) && <span className="rounded-full bg-saffron-soft px-2 py-0.5 text-[10px] font-semibold text-saffron-dark">Mock</span>}
    </span>
  );
}
