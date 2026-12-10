import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Nav } from '@/components/Nav';
import { Providers } from './providers';
import './globals.css';

export const metadata: Metadata = {
  title: 'Ceylon Origin Proof',
  description: 'Privacy-preserving origin proofs for Sri Lankan exports',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a href="#main" className="sr-only rounded-lg bg-white px-3 py-2 text-sm font-medium text-bark-800 shadow focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50">
          Skip to content
        </a>
        <Providers>
          <Nav />
          <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-6 py-8 focus:outline-none print:p-0">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
