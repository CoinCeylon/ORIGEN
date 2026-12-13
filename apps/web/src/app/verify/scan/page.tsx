'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Card } from '@/components/ui';
import { PageHeader } from '@/components/PageHeader';
import { QrScanner } from '@/components/QrScanner';
import { VerifyLookupForm } from '@/components/VerifyLookupForm';
import { batchIdFrom, verifyPath } from '@/lib/verify-link';

/** Public: scan the shipment QR (full verify URL) and jump to /verify/[batchId]. Manual entry always shown. */
export default function VerifyScanPage() {
  const router = useRouter();
  const [unknown, setUnknown] = useState<string | null>(null);

  const onResult = (text: string) => {
    const id = batchIdFrom(text);
    if (!id) {
      setUnknown(text);
      return false; // keep scanning
    }
    router.push(verifyPath(id));
    return true;
  };

  return (
    <div className="mx-auto max-w-md space-y-5">
      <PageHeader title="Scan a shipment QR" description="Point the camera at the QR code on the label." />
      <Card title="Camera">
        <QrScanner onResult={onResult} />
        {unknown && (
          <p role="alert" className="mt-2 rounded-lg border border-chili/30 bg-chili-soft px-3 py-2 text-sm text-chili">
            <span aria-hidden>✕ </span>That QR code is not a Ceylon Origin Proof verify link. Still scanning.
          </p>
        )}
      </Card>
      <Card title="Or enter the batch ID">
        <VerifyLookupForm />
      </Card>
    </div>
  );
}
