'use client';
import {
  cloneElement, isValidElement, useId,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactElement, type ReactNode, type SelectHTMLAttributes,
} from 'react';
import { explorerTxUrl, isMockTx, type Chain } from '@/lib/explorer';

export function Card({ title, children, aside }: { title?: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
      {(title || aside) && (
        <div className="mb-4 flex items-center justify-between gap-4">
          {title && <h2 className="text-base font-semibold text-stone-800">{title}</h2>}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

export function Button({ variant = 'primary', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' }) {
  const styles = {
    primary: 'bg-bark-600 text-white hover:bg-bark-800 disabled:bg-stone-300',
    ghost: 'border border-stone-300 bg-white text-stone-700 hover:bg-stone-100 disabled:text-stone-400',
    danger: 'border border-red-300 bg-white text-red-700 hover:bg-red-50',
  }[variant];
  return <button className={`rounded-lg px-4 py-2 text-sm font-medium transition ${focusRing} ${styles} ${className}`} {...props} />;
}

/** Small underlined action inside tables (revoke, print, …). Always a real button so it is keyboard reachable. */
export function LinkButton({ tone = 'brand', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'brand' | 'danger' }) {
  const color = tone === 'danger' ? 'text-red-700' : 'text-bark-600';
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
      <span className="mb-1 block font-medium text-stone-700">{label}</span>
      {control}
      {error && <span id={errorId} className="mt-1 block text-xs font-medium text-red-700"><span aria-hidden>✕ </span>{error}</span>}
      {hint && <span id={hintId} className="mt-1 block text-xs text-stone-500">{hint}</span>}
    </label>
  );
}

/** Visible keyboard focus for every interactive element (design §12.2). */
export const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bark-600';

const inputCls = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm aria-invalid:border-red-500 focus-visible:border-bark-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bark-600/40';

export const Input = (props: InputHTMLAttributes<HTMLInputElement>) => <input className={inputCls} {...props} />;
export const Select = (props: SelectHTMLAttributes<HTMLSelectElement>) => <select className={inputCls} {...props} />;

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  const e = error as { code?: string; message?: string };
  return (
    <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
      {e.code && <span className="mr-2 font-mono text-xs font-semibold">{e.code}</span>}
      {e.message ?? String(error)}
    </p>
  );
}

const STATUS_COLORS: Record<string, string> = {
  pending: 'bg-amber-100 text-amber-800', confirmed: 'bg-sky-100 text-sky-800', recorded: 'bg-leaf-100 text-leaf-700',
  transferred: 'bg-violet-100 text-violet-800', rejected: 'bg-red-100 text-red-800', active: 'bg-leaf-100 text-leaf-700',
  revoked: 'bg-red-100 text-red-800', suspended: 'bg-amber-100 text-amber-800', published: 'bg-leaf-100 text-leaf-700',
  failed_proof: 'bg-red-100 text-red-800', draft: 'bg-stone-100 text-stone-700',
};

export function Badge({ value }: { value: string }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_COLORS[value] ?? 'bg-stone-100 text-stone-700'}`}>{value.replace('_', ' ')}</span>;
}

/** Short chain transaction reference. Mock ids start with mn_ (Midnight) or ada_ (Cardano). */
export function Tx({ id }: { id: string | null | undefined }) {
  if (!id) return <span className="text-stone-400">—</span>;
  return <code className="rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-600" title={id}>{id.slice(0, 14)}…</code>;
}

export const kg = (grams: number) => `${(grams / 1000).toLocaleString()} kg`;

/**
 * Full transaction id with an explorer link when one is configured (lib/explorer.ts).
 * Mock ids are labelled so a demo never pretends to link to a real chain.
 */
export function TxLink({ chain, id, label }: { chain: Chain; id: string | null | undefined; label: string }) {
  if (!id) return <span className="text-stone-400">—</span>;
  const url = explorerTxUrl(chain, id);
  const code = <code className="break-all rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-700">{id}</code>;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer" className={`underline decoration-stone-300 hover:decoration-bark-600 ${focusRing}`}
          aria-label={`${label} transaction ${id} (opens explorer in a new tab)`}>
          {code} <span aria-hidden className="text-xs text-bark-600">↗</span>
        </a>
      ) : code}
      {isMockTx(chain, id) && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-800">mock</span>}
    </span>
  );
}
