'use client';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';

/**
 * Grower's QR card. The payload is exactly the backend's qrPayload ({p: producerCode, n: card nonce}):
 * no name, phone, land size or capacity is encoded or printed.
 */
export function QrCard({ producerCode, payload, district }: { producerCode: string; payload: string; district: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    QRCode.toDataURL(payload, { errorCorrectionLevel: 'M', margin: 1, width: 480 })
      .then((url) => live && setSrc(url))
      .catch((e: Error) => live && setError(e.message));
    return () => { live = false; };
  }, [payload]);

  return (
    <div className="qr-card mx-auto w-[85.6mm] rounded-xl border-2 border-bark-600 bg-white p-4 text-center text-stone-900 print:break-inside-avoid">
      <p className="text-xs font-semibold uppercase tracking-wide text-bark-800">Ceylon Cinnamon · Grower card</p>
      {src
        ? <img src={src} alt={`QR code for grower ${producerCode}`} className="mx-auto my-2 h-44 w-44" />
        : <div className="mx-auto my-2 flex h-44 w-44 items-center justify-center text-xs text-stone-500">{error ?? 'Rendering…'}</div>}
      <p className="font-mono text-lg font-semibold">{producerCode}</p>
      <p className="text-xs text-stone-600">GI district: {district}</p>
      <p className="mt-2 text-[10px] text-stone-500">Show this card to the collector at each delivery. Simulated issuer, demo only.</p>
    </div>
  );
}
