'use client';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { PARTIES, setSession } from '@/lib/session';
import { useProduct } from '@/lib/ProductContext';
import { PRODUCTS } from '@/lib/products';
import { certName } from '@/lib/certificates';
import { useRulebook } from '@/lib/useRulebook';
import { DataTable } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { StatusBadge } from '@/components/StatusBadge';
import { Button, ErrorText, focusRing } from '@/components/ui';

type Party = (typeof PARTIES)[number];

/** How each simulated organisation is introduced on its card, in display order. Keyed by partyId. */
const CARD: Record<string, { order: number; does: string; title: string; org: (product: string) => string }> = {
  'GI-SIM': { order: 0, does: 'Registers growers', title: 'GI issuer', org: (p) => `${p} GI body (simulated)` },
  'DEA-SIM': { order: 0, does: 'Registers growers', title: 'DEA issuer', org: () => 'Dept. of Export Agriculture role (simulated)' },
  'COL-SOUTH-01': { order: 1, does: 'Records deliveries', title: 'Collector', org: () => 'Southern Cinnamon Processors' },
  'EXP-SIM-01': { order: 2, does: 'Builds export batches', title: 'Exporter', org: () => 'Ceylon Spice Exports' },
  'EDB-SIM': { order: 3, does: 'Issues the export licence', title: 'PCC mark issuer', org: () => 'EDB role (simulated)' },
  'SLSI-SIM': { order: 4, does: 'Inspects consignments', title: 'Inspection issuer', org: () => 'SLSI role (simulated)' },
};

/** Simulated issuers, by the rulebook's issuerRole (certificates) or producerIssuerRole (credentials). */
const ISSUERS: Record<string, { id: string; role: string; name: string }> = {
  dea: { id: 'DEA-SIM', role: 'dea', name: 'DEA (simulated)' },
  edb: { id: 'EDB-SIM', role: 'edb', name: 'EDB (simulated)' },
  slsi: { id: 'SLSI-SIM', role: 'slsi', name: 'SLSI (simulated)' },
};

type SetupRow = { issuerId: string; issues: string; outcome: 'created' | 'existing' };

export default function DemoConsole() {
  const { product } = useProduct();
  const productName = PRODUCTS.find((p) => p.id === product)?.name ?? product;
  const rulebook = useRulebook();
  const router = useRouter();
  const [setupMsg, setSetupMsg] = useState<string | null>(null);
  const [setupRows, setSetupRows] = useState<SetupRow[]>([]);

  const login = useMutation({
    mutationFn: async (p: Party) => {
      const { token } = await api.login(p.role, p.partyId);
      setSession({ token, role: p.role, partyId: p.partyId });
      return p;
    },
    onSuccess: (p) => router.push(p.home),
  });

  const setup = useMutation({
    mutationFn: async () => {
      const { token } = await api.login('admin', 'ADMIN');
      setSession({ token, role: 'admin', partyId: 'ADMIN' });
      const rows: SetupRow[] = [];
      const requirements = rulebook.data?.requiredCertificates ?? [];
      const issuerRoles: string[] = [...new Set(requirements.map((r) => r.issuerRole))];
      // GI-SIM is registered at contract deploy; any other producer issuer (DEA for pepper) is created here.
      const producerRole = rulebook.data?.producerIssuerRole;
      if (producerRole && producerRole !== 'gi') issuerRoles.unshift(producerRole);
      for (const issuerRole of issuerRoles) {
        const issuer = ISSUERS[issuerRole];
        if (!issuer) continue;
        const issues = issuerRole === producerRole
          ? 'Producer credentials'
          : requirements.filter((r) => r.issuerRole === issuerRole).map((r) => r.anyOf.map(certName).join(' or ')).join(', ');
        try {
          await api.createIssuer({ issuerId: issuer.id, role: issuer.role, name: issuer.name, product });
          rows.push({ issuerId: issuer.id, issues, outcome: 'created' });
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 409)) throw e;
          rows.push({ issuerId: issuer.id, issues, outcome: 'existing' });
        }
      }
      return rows;
    },
    onSuccess: (rows) => {
      const made = rows.filter((r) => r.outcome === 'created').map((r) => r.issuerId);
      setSetupRows(rows);
      setSetupMsg(made.length ? `Created ${made.join(', ')} and published them on Cardano.` : 'Issuers already exist.');
    },
  });

  const parties = PARTIES
    .filter((p) => p.role !== 'admin')
    // Issuer cards appear only for issuer roles the rulebook asks for.
    .filter((p) => p.role !== 'cert_issuer' || rulebook.data?.requiredCertificates.some((r) => r.issuerRole === p.issuerRole))
    // One grower-registering card: the issuer role this product's rulebook names (GI for cinnamon, DEA for pepper).
    .filter((p) => p.role !== 'gi_issuer' || p.issuerRole === (rulebook.data?.producerIssuerRole ?? 'gi'))
    .sort((a, b) => (CARD[a.partyId]?.order ?? 99) - (CARD[b.partyId]?.order ?? 99));

  return (
    <div className="space-y-5">
      <PageHeader title="Choose who you are"
        description="Each card is one simulated organisation. You can switch at any time from the top right of every page." />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {parties.map((p) => {
          const card = CARD[p.partyId];
          return (
            <button key={p.partyId} type="button" data-testid={`role-${p.partyId}`} onClick={() => login.mutate(p)}
              disabled={login.isPending}
              className={`rounded-[10px] border border-line bg-white p-[18px] text-left transition hover:border-ink disabled:opacity-60 ${focusRing}`}>
              <span className="block text-xs text-muted">{card?.does ?? p.role.replace(/_/g, ' ')}</span>
              <span className="mt-0.5 block font-display text-base font-semibold text-ink">{card?.title ?? p.label}</span>
              <span className="mt-1 block text-xs text-muted">{card ? card.org(productName) : p.partyId}</span>
            </button>
          );
        })}
        <div className="rounded-[10px] border border-line bg-paper p-[18px]">
          <span className="block text-xs text-muted">Confirms deliveries by SMS</span>
          <span className="mt-0.5 block font-display text-base font-semibold text-ink">Grower phone</span>
          <span className="mt-1 block text-xs text-muted">Opened from a delivery</span>
        </div>
      </div>
      <ErrorText error={login.error} />

      <section className="rounded-[10px] border border-line bg-white p-[18px]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-ink">Set up the issuers</h2>
            <p className="mt-0.5 text-sm text-muted">Once per database. Registers each issuer&apos;s public key on Cardano so buyers can check their signatures.</p>
          </div>
          <Button data-testid="setup-issuers-btn" onClick={() => setup.mutate()} disabled={setup.isPending || rulebook.isLoading}>
            {setup.isPending ? 'Creating issuers…' : 'Create issuers'}
          </Button>
        </div>
        {setupMsg && <p data-testid="setup-issuers-status" role="status" className="mt-3 text-sm text-leaf">{setupMsg}</p>}
        <ErrorText error={setup.error ?? rulebook.error} />
      </section>

      {setupRows.length > 0 && (
        <section className="rounded-[10px] border border-line bg-white p-[18px]">
          <DataTable caption="Issuers" columns={[{ label: 'Issuer' }, { label: 'Issues' }, { label: 'Status' }, { label: 'Public key' }]}>
            {setupRows.map((r) => (
              <tr key={r.issuerId}>
                <td className="font-semibold">{r.issuerId}</td>
                <td>{r.issues}</td>
                <td><StatusBadge value="active" label="registered" /></td>
                <td className="text-muted">{r.outcome === 'created' ? 'Published on Cardano just now' : 'Already on Cardano'}</td>
              </tr>
            ))}
            {rulebook.data?.producerIssuerRole === 'gi' && <tr>
              <td className="font-semibold">GI-SIM</td>
              <td>Producer credentials</td>
              <td><StatusBadge value="active" label="registered on Midnight" /></td>
              <td className="text-muted">At contract deploy</td>
            </tr>}
          </DataTable>
        </section>
      )}
    </div>
  );
}
