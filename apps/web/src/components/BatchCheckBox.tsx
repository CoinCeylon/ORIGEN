'use client';
import { useRouter } from 'next/navigation';
import { useId, useState, type FormEvent } from 'react';
import { batchIdFrom, verifyPath } from '@/lib/verify-link';
import { focusRing } from './ui';

/** Compact batch ID box (landing, not found): one input with an inline submit button. Accepts a pasted verify link too. */
export function BatchCheckBox({ initial = '', submitLabel = 'Check' }: { initial?: string; submitLabel?: string }) {
  const router = useRouter();
  const id = useId();
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string>();
  const go = (e: FormEvent) => {
    e.preventDefault();
    const batchId = batchIdFrom(value);
    if (!batchId) return setError('Enter a batch ID like CC-2026-001, or paste the verify link.');
    setError(undefined);
    router.push(verifyPath(batchId));
  };
  return (
    <form onSubmit={go} noValidate>
      <label htmlFor={id} className="sr-only">Batch ID</label>
      <div className="flex items-center rounded-lg border border-line bg-white focus-within:border-ink focus-within:ring-2 focus-within:ring-ink/25">
        <input id={id} value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" spellCheck={false}
          aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined}
          placeholder="Enter a batch ID or scan the QR"
          className="min-w-0 flex-1 rounded-l-lg bg-transparent px-3 py-2.5 text-sm text-ink placeholder:text-muted/80 focus:outline-none" />
        <button type="submit" className={`rounded-r-lg px-4 py-2.5 text-sm font-semibold text-ink hover:bg-paper ${focusRing}`}>{submitLabel}</button>
      </div>
      {error && <p id={`${id}-error`} role="alert" className="mt-1.5 text-xs font-medium text-chili"><span aria-hidden>✕ </span>{error}</p>}
    </form>
  );
}
