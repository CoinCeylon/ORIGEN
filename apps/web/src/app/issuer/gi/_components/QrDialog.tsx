'use client';
import { useEffect, useRef } from 'react';
import { QrCard } from '@/components/QrCard';
import { Button } from '@/components/ui';

export type PrintableCard = { producerCode: string; payload: string; district: string; product: string };

/** Modal shown once after registration: the printable grower card. Escape or "Done" closes it. */
export function QrDialog({ card, onClose }: { card: PrintableCard; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="qr-dialog-title"
      className="m-auto w-[min(92vw,420px)] rounded-[10px] border border-line bg-white p-0 text-ink backdrop:bg-ink/50 print:hidden">
      <div data-testid="grower-qr-card" className="p-6">
        <h2 id="qr-dialog-title" className="font-display text-xl font-semibold">Producer registered</h2>
        <p className="mt-1 text-sm text-muted">Print the QR card now. It is only shown once, at registration.</p>
        <div className="mt-4"><QrCard {...card} /></div>
        <p className="mt-3 text-xs text-muted">The card holds the producer code and a card nonce only: no name, phone, land size or capacity.</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => window.print()}>Print QR card</Button>
          <Button type="button" onClick={() => ref.current?.close()} autoFocus>Done</Button>
        </div>
      </div>
    </dialog>
  );
}
