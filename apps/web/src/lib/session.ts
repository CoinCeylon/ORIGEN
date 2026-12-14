'use client';
import type { Role } from '@cop/shared';

/** Demo session: one signed token per browser tab, kept in localStorage. */
export type Session = { token: string; role: Role; partyId: string };

const KEY = 'cop.session';

export function getSession(): Session | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function setSession(s: Session | null) {
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
    window.dispatchEvent(new Event('cop-session'));
  } catch {
    // storage unavailable: session lasts until reload
  }
}

/** Demo parties: who you can log in as. */
export const PARTIES: { role: Role; partyId: string; label: string; home: string; issuerRole?: 'edb' | 'slsi' | 'gi' | 'dea' }[] = [
  { role: 'gi_issuer', partyId: 'GI-SIM', label: 'GI issuer', home: '/issuer/gi', issuerRole: 'gi' },
  { role: 'gi_issuer', partyId: 'DEA-SIM', label: 'DEA issuer (pepper growers)', home: '/issuer/gi', issuerRole: 'dea' },
  { role: 'cert_issuer', partyId: 'EDB-SIM', label: 'EDB (PCC mark issuer)', home: '/issuer/certs', issuerRole: 'edb' },
  { role: 'cert_issuer', partyId: 'SLSI-SIM', label: 'SLSI (inspection issuer)', home: '/issuer/certs', issuerRole: 'slsi' },
  { role: 'collector', partyId: 'COL-SOUTH-01', label: 'Collector: Southern Cinnamon Processors', home: '/collector' },
  { role: 'exporter', partyId: 'EXP-SIM-01', label: 'Exporter: Ceylon Spice Exports', home: '/exporter' },
  { role: 'admin', partyId: 'ADMIN', label: 'Admin', home: '/demo' },
];
