import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Bitter, Source_Sans_3 } from 'next/font/google';
import { AppShell } from '@/components/AppShell';
import { Providers } from './providers';
import './globals.css';

const bitter = Bitter({ subsets: ['latin'], variable: '--font-bitter', display: 'swap' });
const sourceSans = Source_Sans_3({ subsets: ['latin'], variable: '--font-source-sans', display: 'swap' });

export const metadata: Metadata = {
  title: 'Ceylon Origin Proof',
  description: 'Privacy-preserving origin proofs for Sri Lankan exports',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${bitter.variable} ${sourceSans.variable}`}>
      <body>
        <a href="#main" className="sr-only rounded-lg bg-white px-3 py-2 text-sm font-medium text-ink shadow focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50">
          Skip to content
        </a>
        <Providers>
          <AppShell>{children}</AppShell>
        </Providers>
      </body>
    </html>
  );
}
