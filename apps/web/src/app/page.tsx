import Link from 'next/link';
import { BatchCheckBox } from '@/components/BatchCheckBox';
import { Seal } from '@/components/Seal';
import { focusRing } from '@/lib/styles';
import { PRODUCTS } from '@/lib/products';

const CHECKS = [
  {
    title: '1. Origin, proven privately',
    border: 'border-ink',
    text: "Each delivery is confirmed by the grower by SMS and recorded on Midnight. A zero-knowledge proof shows the batch is backed by real, unused deliveries within each farm's capacity.",
  },
  {
    title: '2. Certificates, checked openly',
    border: 'border-quill',
    text: 'Export licences and inspections are signed by registered issuers and fingerprinted on Cardano. Tampering, expiry and revocation all show.',
  },
  {
    title: '3. The batch, verified by the buyer',
    border: 'border-leaf',
    text: 'Scanning the QR re-checks both chains live and shows every result in plain words, with links anyone can follow.',
  },
];

/** Short line under each product name. Products without a line show nothing. */
const PRODUCT_BLURB: Record<string, string> = {
  cinnamon: 'GI districts, PCC mark, SLSI inspection',
  pepper: 'A new rulebook file, not new code',
};

const btn = `inline-flex items-center rounded-lg px-5 py-2.5 text-sm font-semibold transition ${focusRing}`;

export default function Landing() {
  return (
    <>
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-6 py-14 lg:grid-cols-[1fr_400px]">
        <div>
          <h1 className="font-display text-4xl font-semibold leading-[1.1] text-ink sm:text-5xl">
            Prove where your cinnamon was grown. Keep who grew it private.
          </h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-ink-2">
            Exporters prove every gram came from registered, confirmed growers, and buyers check the proof and the
            certificates themselves. Growers&apos; names, farm sizes and sales stay off the record.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/verify" className={`${btn} bg-brand text-white hover:bg-brand-dark`}>Verify a batch</Link>
            <Link href="/demo" className={`${btn} border border-line bg-white text-ink hover:bg-paper`}>Open demo console</Link>
          </div>
        </div>

        <div className="rounded-[10px] border border-line bg-white p-5">
          <div className="flex items-center gap-4">
            <Seal tone="ok" product="Ceylon Cinnamon" year={2026} batchId="CC-2026-001" size={84} />
            <div>
              <p className="text-xs text-muted">Example · Batch CC-2026-001</p>
              <p className="font-display text-xl font-semibold text-leaf">Origin verified</p>
              <p className="text-xs text-muted">1,000 kg dried quills, to Hamburg</p>
            </div>
          </div>
          <div className="mt-4">
            <BatchCheckBox />
          </div>
        </div>
      </section>

      <section id="how-it-works" className="scroll-mt-4 border-y border-line bg-white">
        <div className="mx-auto max-w-6xl px-6 py-12">
          <h2 className="font-display text-2xl font-semibold text-ink">Three checks behind every batch</h2>
          <div className="mt-6 grid gap-6 md:grid-cols-3">
            {CHECKS.map((c) => (
              <div key={c.title} className={`border-t-[3px] pt-4 ${c.border}`}>
                <h3 className="text-sm font-semibold text-ink">{c.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{c.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="products" className="scroll-mt-4 mx-auto max-w-6xl px-6 py-12">
        <h2 className="font-display text-2xl font-semibold text-ink">One engine, any export product</h2>
        <ul className="mt-6 grid gap-4 md:grid-cols-3">
          {PRODUCTS.map((p) => (
            <ProductCard key={p.id} name={p.name} blurb={PRODUCT_BLURB[p.id]} live={p.available} tag={p.available ? 'Live' : (p.note ?? 'Coming')} />
          ))}
          <ProductCard name="Tea, rubber, cloves" blurb="Same three checks" live={false} tag="Planned" />
        </ul>
      </section>
    </>
  );
}

function ProductCard({ name, blurb, live, tag }: { name: string; blurb?: string; live: boolean; tag: string }) {
  return (
    <li className={`flex items-center gap-4 rounded-[10px] border bg-white p-[18px] ${live ? 'border-quill' : 'border-line'}`}>
      <span aria-hidden className={`h-10 w-10 shrink-0 rounded-full ${live ? 'bg-quill-soft' : 'bg-stone-200'}`} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-ink">{name}</p>
        {blurb && <p className="text-xs text-muted">{blurb}</p>}
      </div>
      <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${live ? 'bg-leaf-soft text-leaf' : 'bg-stone-100 text-muted'}`}>
        {live && <span aria-hidden>✓ </span>}{tag}
      </span>
    </li>
  );
}
