'use client';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button, Card, Field, Input } from '@/components/ui';

/** Manual entry. Camera QR scanning (@zxing/browser) is M5's next step. */
export default function VerifyLookup() {
  const router = useRouter();
  const [id, setId] = useState('CC-2026-001');
  const go = (e: FormEvent) => { e.preventDefault(); router.push(`/verify/${encodeURIComponent(id.trim())}`); };
  return (
    <div className="mx-auto max-w-md">
      <Card title="Verify a shipment">
        <form onSubmit={go} className="space-y-3">
          <Field label="Batch ID" hint="Printed under the QR code on the shipment"><Input value={id} onChange={(e) => setId(e.target.value)} /></Field>
          <Button type="submit" className="w-full">Check</Button>
        </form>
      </Card>
    </div>
  );
}
