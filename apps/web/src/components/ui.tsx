'use client';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';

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
  return <button className={`rounded-lg px-4 py-2 text-sm font-medium transition ${styles} ${className}`} {...props} />;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-stone-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-stone-500">{hint}</span>}
    </label>
  );
}

const inputCls = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:border-bark-600 focus:outline-none focus:ring-2 focus:ring-bark-100';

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
