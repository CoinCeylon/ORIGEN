'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Role } from '@cop/shared';
import { alertsQuery } from '@/lib/alerts';
import { api } from '@/lib/api';
import { useProduct } from '@/lib/ProductContext';
import { PRODUCTS } from '@/lib/products';
import { useRulebook } from '@/lib/useRulebook';
import type { Session } from '@/lib/session';
import { BrandMark } from './BrandMark';
import { PublicHeader } from './PublicHeader';
import { focusRing } from './ui';
import { useSession } from './useSession';

/** Routes that use the public header instead of the portal sidebar: the landing page and the buyer pages. */
const PUBLIC_ROUTES = ['/', '/verify'];

/** The role switcher (demo console). */
const DEMO_HREF = '/demo';

type NavLink = { href: string; label: string };

const ROLE_LINKS: Record<Role, NavLink[]> = {
  gi_issuer: [{ href: '/issuer/gi', label: 'Producers' }, { href: '/alerts', label: 'Alerts' }],
  cert_issuer: [{ href: '/issuer/certs', label: 'Certificates' }],
  collector: [{ href: '/collector', label: 'Deliveries' }],
  exporter: [{ href: '/exporter', label: 'New batch' }],
  admin: [{ href: DEMO_HREF, label: 'Demo console' }, { href: '/alerts', label: 'Alerts' }],
};

const ALWAYS: NavLink[] = [{ href: '/dashboard', label: 'Dashboard' }, { href: '/verify', label: 'Verify a batch' }];

/** Section names for the header breadcrumb. */
const SECTIONS: { prefix: string; label: string }[] = [
  { prefix: '/issuer/gi', label: 'Producers' },
  { prefix: '/issuer/certs', label: 'Certificates' },
  { prefix: '/collector', label: 'Deliveries' },
  { prefix: '/exporter', label: 'Batches' },
  { prefix: '/alerts', label: 'Alerts' },
  { prefix: '/dashboard', label: 'Dashboard' },
  { prefix: '/sms', label: "Grower's phone" },
];

/** Focus ring for controls on the green sidebar, where the default quill outline has too little contrast. */
const sidebarFocus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

/** Small section label in the sidebar. */
const sectionLabel = 'px-3 text-[11px] font-semibold uppercase tracking-wider text-white/60';

const isPublic = (path: string) => PUBLIC_ROUTES.some((r) => path === r || path.startsWith(`${r}/`));
const isActive = (path: string, href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`));

function linksFor(session: Session | null | undefined): NavLink[] {
  const own = session ? ROLE_LINKS[session.role] : [{ href: DEMO_HREF, label: 'Demo console' }];
  return [...own, ...ALWAYS];
}

function initials(partyId: string) {
  return partyId.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() || '··';
}

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  if (isPublic(path)) {
    // The landing page lays out its own full-width bands.
    const mainCls = path === '/' ? '' : 'mx-auto max-w-6xl px-6 py-8';
    return (
      <>
        <PublicHeader />
        <main id="main" tabIndex={-1} className={`${mainCls} focus:outline-none print:p-0`}>{children}</main>
      </>
    );
  }
  return (
    <div className="min-h-screen md:flex">
      <Sidebar path={path} />
      <div className="min-w-0 flex-1">
        <PortalHeader path={path} />
        <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-6 py-6 focus:outline-none print:p-0 md:px-8">{children}</main>
      </div>
    </div>
  );
}

function Sidebar({ path }: { path: string }) {
  const session = useSession();
  const health = useQuery({ queryKey: ['health'], queryFn: api.health });
  // Open-alert count next to "Alerts", for roles that can see alerts. Polls slowly outside the alerts page.
  const canSeeAlerts = session?.role === 'gi_issuer' || session?.role === 'admin';
  const openAlerts = useQuery({ ...alertsQuery(false, canSeeAlerts), refetchInterval: 15_000 });
  const openCount = canSeeAlerts ? openAlerts.data?.length ?? 0 : 0;
  return (
    <aside className="flex flex-col gap-6 bg-brand px-3 py-5 text-white print:hidden md:sticky md:top-0 md:h-screen md:w-60 md:shrink-0">
      <Link href={DEMO_HREF} className={`flex items-center gap-2.5 rounded px-3 ${sidebarFocus}`}>
        <BrandMark size={26} tone="light" />
        <span className="font-display text-lg font-semibold">Origin Proof</span>
      </Link>

      <SidebarProduct />

      <nav aria-label="Portal" className="flex flex-row flex-wrap gap-0.5 border-t border-white/15 pt-5 text-sm md:flex-col">
        <p aria-hidden className={`${sectionLabel} mb-1.5 hidden md:block`}>Menu</p>
        {linksFor(session).map((l) => {
          const active = isActive(path, l.href);
          return (
            <Link key={l.href + l.label} href={l.href} aria-current={active ? 'page' : undefined}
              className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 ${sidebarFocus} ${active ? 'bg-white font-semibold text-ink' : 'text-white/90 hover:bg-white/15 hover:text-white'}`}>
              <span>{l.label}</span>
              {l.href === '/alerts' && openCount > 0 && (
                <span className="rounded-full bg-saffron-soft px-1.5 text-[11px] font-semibold text-saffron-dark">
                  {openCount}<span className="sr-only"> open</span>
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto border-t border-white/15 px-3 pt-4 text-[11px] leading-5 text-white/80" role="status">
        {health.data ? (
          <div data-testid="backend-health">
            <p className="text-white"><span aria-hidden className="text-leaf-100">● </span>Backend connected</p>
            <p>Midnight: {health.data.chain.midnight} · Cardano: {health.data.chain.cardano}</p>
          </div>
        ) : (
          <p><span aria-hidden className="text-chili-soft">● </span>{health.isLoading ? 'Checking backend…' : 'Backend not reachable'}</p>
        )}
      </div>
    </aside>
  );
}

function PortalHeader({ path }: { path: string }) {
  const session = useSession();
  const section = path === DEMO_HREF ? 'Demo console' : (SECTIONS.find((s) => path.startsWith(s.prefix))?.label ?? '');
  const who = session?.partyId;
  return (
    <header className="border-b border-line bg-paper print:hidden">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-6 py-3 md:px-8">
        <nav aria-label="Breadcrumb" className="min-w-0 truncate text-xs text-muted">
          {who && <><span>{who}</span><span aria-hidden className="mx-1.5">›</span></>}
          <span className="text-ink-2">{section}</span>
        </nav>
        <span className="ml-auto rounded-full bg-saffron-soft px-2.5 py-1 text-[11px] text-saffron-dark">Simulated issuers and synthetic data</span>
        <Link data-testid="nav-role" href={DEMO_HREF} title="Switch role"
          className={`flex items-center gap-2 rounded-full py-0.5 pl-0.5 pr-3 text-xs text-ink-2 hover:bg-white ${focusRing}`}>
          {session ? (
            <>
              <span aria-hidden className="grid h-7 w-7 place-items-center rounded-full bg-quill-soft text-[11px] font-semibold text-quill">{initials(session.partyId)}</span>
              <span>{session.partyId}</span>
              <span className="sr-only">, switch role</span>
              <span aria-hidden>▾</span>
            </>
          ) : (
            <span className="pl-2.5">Choose a role</span>
          )}
        </Link>
      </div>
    </header>
  );
}

/** Product selector: every portal page reads the selected product's rulebook (design §2.2: a product is a rulebook file). */
function SidebarProduct() {
  const { product, setProduct } = useProduct();
  const rulebook = useRulebook();
  const period = rulebook.data ? `${rulebook.data.period.kind === 'season' ? 'season' : 'year'} ${rulebook.data.period.current}` : '';
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="sidebar-product" className={sectionLabel}>Product</label>
      <div className="relative">
        <select id="sidebar-product" data-testid="product-select" value={product} onChange={(e) => setProduct(e.target.value)}
          className={`block w-full cursor-pointer appearance-none rounded-lg bg-white/10 py-2 pl-3 pr-8 text-sm font-semibold text-white transition hover:bg-white/15 ${sidebarFocus}`}>
          {PRODUCTS.map((p) => <option key={p.id} value={p.id} disabled={!p.available} className="text-ink">{p.name}</option>)}
        </select>
        <svg aria-hidden viewBox="0 0 16 16" className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/70">
          <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      {rulebook.data && <p className="px-3 text-[11px] text-white/60">Rulebook v{rulebook.data.version} · {period}</p>}
    </div>
  );
}
