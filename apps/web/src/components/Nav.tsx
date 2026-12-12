'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from './useSession';

const LINKS = [
  { href: '/issuer/gi', label: 'GI issuer' },
  { href: '/issuer/certs', label: 'Certificates' },
  { href: '/collector', label: 'Collector' },
  { href: '/exporter', label: 'Exporter' },
  { href: '/alerts', label: 'Alerts' },
  { href: '/verify', label: 'Verify (buyer)' },
];

export function Nav() {
  const path = usePathname();
  const session = useSession();
  return (
    <header className="border-b border-stone-200 bg-white print:hidden">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-6 py-3">
        <Link href="/" className="font-semibold text-bark-800">Ceylon Origin Proof</Link>
        <nav className="flex flex-wrap gap-1 text-sm">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href}
              className={`rounded-md px-3 py-1.5 ${path.startsWith(l.href) ? 'bg-bark-50 font-medium text-bark-800' : 'text-stone-600 hover:bg-stone-100'}`}>
              {l.label}
            </Link>
          ))}
        </nav>
        <Link data-testid="nav-role" href="/" className="ml-auto rounded-full bg-stone-100 px-3 py-1 text-xs text-stone-700 hover:bg-stone-200">
          {session ? `${session.role} · ${session.partyId}` : 'Choose a role'}
        </Link>
      </div>
      <div className="bg-amber-50 py-1 text-center text-xs text-amber-800">
        Simulated issuers and synthetic data. Demo only.
      </div>
    </header>
  );
}
