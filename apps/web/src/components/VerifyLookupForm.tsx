'use client';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { batchIdFrom, verifyPath } from '@/lib/verify-link';
import { Button, Field, Input } from './ui';

/** Manual batch ID entry. Always offered next to the camera (design §12.2). Accepts a pasted verify URL too. */
export function VerifyLookupForm({ initial = '' }: { initial?: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string>();
  const go = (e: FormEvent) => {
    e.preventDefault();
    const id = batchIdFrom(value);
    if (!id) return setError('Enter a batch ID like CC-2026-001, or paste the verify link');
    setError(undefined);
    router.push(verifyPath(id));
  };
  return (
    <form onSubmit={go} noValidate className="space-y-3">
      <Field label="Batch ID" hint="Printed under the QR code on the shipment" error={error}>
        <Input data-testid="verify-batch-input" value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" spellCheck={false} />
      </Field>
      <Button data-testid="verify-submit" type="submit" className="w-full">Check</Button>
    </form>
  );
}
