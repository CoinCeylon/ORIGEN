'use client';
import Link from 'next/link';
import { BrandMark } from './BrandMark';
import { focusRing } from './ui';

/** Header for public pages (landing, buyer verify): brand, demo console link, simulated-data banner. No sidebar. */
export function PublicHeader() {
  return (
    <header className="border-b border-line bg-white print:hidden">
      <div className="mx-auto flex max-w-6xl items-center gap-6 px-6 py-3">
        <Link href="/" className={`flex items-center gap-2.5 rounded ${focusRing}`}>
          <BrandMark size={26} />
          <span className="font-display text-base font-semibold text-ink">Ceylon Origin Proof</span>
        </Link>
        <nav aria-label="Main" className="ml-auto flex items-center gap-1 text-sm">
          <Link href="/#how-it-works" className={`hidden rounded-lg px-3 py-1.5 text-ink-2 hover:bg-paper sm:inline-block ${focusRing}`}>How it works</Link>
          <Link href="/#products" className={`hidden rounded-lg px-3 py-1.5 text-ink-2 hover:bg-paper sm:inline-block ${focusRing}`}>Products</Link>
          <Link href="/verify" className={`rounded-lg px-3 py-1.5 text-ink-2 hover:bg-paper ${focusRing}`}>Verify a batch</Link>
          <Link href="/demo" className={`rounded-lg bg-brand px-4 py-2 font-medium text-white hover:bg-brand-dark ${focusRing}`}>Open demo console</Link>
        </nav>
      </div>
      <div className="bg-saffron-soft py-1.5 text-center text-xs text-saffron-dark">
        Demo with simulated issuers and synthetic data. No real producers or certificates.
      </div>
    </header>
  );
}
