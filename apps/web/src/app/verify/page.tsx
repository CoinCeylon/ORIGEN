'use client';
import Link from 'next/link';
import { Card, focusRing } from '@/components/ui';
import { PageHeader } from '@/components/PageHeader';
import { VerifyLookupForm } from '@/components/VerifyLookupForm';

export default function VerifyLookup() {
  return (
    <div className="mx-auto max-w-md">
      <PageHeader title="Verify a batch" description="Check a shipment's origin proof and certificates, live on both chains." />
      <Card title="Enter the batch ID" aside={
        <Link href="/verify/scan" className={`rounded-lg border border-line bg-white px-3 py-1.5 text-sm font-semibold text-ink hover:bg-paper ${focusRing}`}>Scan QR</Link>
      }>
        <VerifyLookupForm initial="CC-2026-001" />
      </Card>
    </div>
  );
}
