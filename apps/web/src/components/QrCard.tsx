'use client';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { BrandMark } from './BrandMark';

/**
 * Grower's QR card. The payload is exactly the backend's qrPayload ({p: producerCode, n: card nonce}):
 * no name, phone, land size or capacity is encoded or printed.
 */
export function QrCard({ producerCode, payload, district, product = 'Ceylon Cinnamon' }: {
  producerCode: string; payload: string; district: string; product?: string;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    QRCode.toDataURL(payload, { errorCorrectionLevel: 'M', margin: 1, width: 480, color: { dark: '#1f2a44', light: '#ffffff' } })
      .then((url) => live && setSrc(url))
      .catch((e: Error) => live && setError(e.message));
    return () => { live = false; };
  }, [payload]);

  return (
    <div className="qr-card mx-auto w-[85.6mm] rounded-[10px] border-2 border-ink bg-white p-4 text-center text-ink print:break-inside-avoid">
      <p className="flex items-center justify-center gap-1.5 text-xs font-semibold text-quill">
        <BrandMark size={16} /> {product} · Grower card
      </p>
      {src
        ? <img src={src} alt={`QR code for grower ${producerCode}`} className="mx-auto my-2 h-44 w-44" />
        : <div className="mx-auto my-2 flex h-44 w-44 items-center justify-center text-xs text-muted">{error ?? 'Rendering…'}</div>}
      <p className="font-mono text-lg font-semibold">{producerCode}</p>
      <p className="text-xs text-ink-2">GI district: {district}</p>
      <p className="mt-2 text-[10px] text-muted">Show this card to the collector at each delivery. Simulated issuer, demo only.</p>
    </div>
  );
}
