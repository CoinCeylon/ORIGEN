'use client';
import Link from 'next/link';
import { Card, focusRing } from '@/components/ui';
import { VerifyLookupForm } from '@/components/VerifyLookupForm';

export default function VerifyLookup() {
  return (
    <div className="mx-auto max-w-md">
      <Card title="Verify a shipment" aside={
        <Link href="/verify/scan" className={`rounded-lg border border-stone-300 px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-100 ${focusRing}`}>Scan QR</Link>
      }>
        <VerifyLookupForm initial="CC-2026-001" />
      </Card>
    </div>
  );
}
