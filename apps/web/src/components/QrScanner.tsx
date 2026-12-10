'use client';
import type { IScannerControls } from '@zxing/browser';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from './ui';

type Status =
  | { kind: 'starting' }
  | { kind: 'scanning' }
  | { kind: 'unsupported' }
  | { kind: 'denied' }
  | { kind: 'no_camera' }
  | { kind: 'error'; message: string };

const MESSAGES: Record<Exclude<Status['kind'], 'starting' | 'scanning' | 'error'>, string> = {
  unsupported: 'This browser cannot open the camera here. Camera access needs HTTPS (or localhost). Enter the batch ID below instead.',
  denied: 'Camera permission was denied. Allow camera access in your browser settings and try again, or enter the batch ID below.',
  no_camera: 'No camera was found on this device. Enter the batch ID below instead.',
};

function classify(e: unknown): Status {
  const name = (e as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return { kind: 'denied' };
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') return { kind: 'no_camera' };
  return { kind: 'error', message: (e as Error)?.message ?? 'Could not start the camera' };
}

/**
 * Camera QR scanner (@zxing/browser, loaded only in the browser). Calls onResult with each decoded text;
 * return true from onResult to stop scanning. The camera is released on unmount.
 */
export function QrScanner({ onResult }: { onResult: (text: string) => boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const controls = useRef<IScannerControls | null>(null);
  const [status, setStatus] = useState<Status>({ kind: 'starting' });
  const [attempt, setAttempt] = useState(0);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;

  useEffect(() => {
    let cancelled = false;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setStatus({ kind: 'unsupported' });
      return;
    }
    setStatus({ kind: 'starting' });
    (async () => {
      try {
        const { BrowserQRCodeReader } = await import('@zxing/browser');
        const reader = new BrowserQRCodeReader();
        const c = await reader.decodeFromConstraints({ video: { facingMode: 'environment' } }, video.current!, (result, _err, ctl) => {
          if (result && onResultRef.current(result.getText())) ctl.stop();
        });
        if (cancelled) return c.stop();
        controls.current = c;
        setStatus({ kind: 'scanning' });
      } catch (e) {
        if (!cancelled) setStatus(classify(e));
      }
    })();
    return () => {
      cancelled = true;
      controls.current?.stop();
      controls.current = null;
    };
  }, [attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const failed = status.kind !== 'starting' && status.kind !== 'scanning';

  return (
    <div>
      <div className={`relative overflow-hidden rounded-lg bg-stone-900 ${failed ? 'hidden' : ''}`}>
        <video ref={video} className="aspect-square w-full object-cover" muted playsInline aria-label="Camera preview" />
        <div aria-hidden className="pointer-events-none absolute inset-[15%] rounded-lg border-2 border-white/80" />
      </div>
      <p role="status" aria-live="polite" className="mt-2 text-sm text-stone-600">
        {status.kind === 'starting' && 'Starting camera…'}
        {status.kind === 'scanning' && 'Point the camera at the QR code on the shipment.'}
      </p>
      {failed && (
        <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p><span aria-hidden>⚠ </span>{status.kind === 'error' ? `Camera error: ${status.message}` : MESSAGES[status.kind]}</p>
          {status.kind !== 'unsupported' && <Button type="button" variant="ghost" className="mt-2" onClick={retry}>Try again</Button>}
        </div>
      )}
    </div>
  );
}
