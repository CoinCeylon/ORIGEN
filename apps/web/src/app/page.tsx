'use client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { PARTIES, setSession } from '@/lib/session';
import { useProduct } from '@/lib/ProductContext';
import { useRulebook } from '@/lib/useRulebook';
import { Button, Card, ErrorText } from '@/components/ui';

const STEPS = [
  ['Set up', 'Create the simulated certificate issuers (once per database).'],
  ['GI issuer', 'Register growers. The AI checks claimed capacity against land size.'],
  ['Collector', 'Record a delivery. The grower gets an SMS.'],
  ['SMS', 'Reply 1 to confirm. The delivery is recorded on Midnight.'],
  ['Collector', 'Transfer recorded deliveries to the exporter.'],
  ['EDB / SLSI', 'Issue the PCC mark and the inspection for batch CC-2026-001.'],
  ['Exporter', 'Build the batch, prove it and publish it. Get the QR code.'],
  ['Buyer', 'Open the verify link and see every check.'],
];

export default function Home() {
  const { product } = useProduct();
  const rulebook = useRulebook();
  const router = useRouter();
  const health = useQuery({ queryKey: ['health'], queryFn: api.health });
  const [setupMsg, setSetupMsg] = useState<string | null>(null);

  const login = useMutation({
    mutationFn: async (p: (typeof PARTIES)[number]) => {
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
      const made: string[] = [];
      const issuerIds: Record<string, { id: string; role: string; name: string }> = {
        edb: { id: 'EDB-SIM', role: 'edb', name: 'EDB (simulated)' },
        slsi: { id: 'SLSI-SIM', role: 'slsi', name: 'SLSI (simulated)' },
      };
      const issuerRoles = [...new Set(rulebook.data?.requiredCertificates.map((requirement) => requirement.issuerRole) ?? [])];
      for (const issuerRole of issuerRoles) {
        const issuer = issuerIds[issuerRole];
        if (!issuer) continue;
        try {
          await api.createIssuer({ issuerId: issuer.id, role: issuer.role, name: issuer.name, product });
          made.push(issuer.id);
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 409)) throw e;
        }
      }
      return made;
    },
    onSuccess: (made) => setSetupMsg(made.length ? `Created ${made.join(', ')} and published them on Cardano.` : 'Issuers already exist.'),
  });

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-bark-800">Choose who you are</h1>
          <p className="mt-1 text-sm text-stone-600">Every role is a simulated organisation. Switch at any time.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {PARTIES.filter((p) => p.role !== 'admin' && (p.role !== 'cert_issuer' || rulebook.data?.requiredCertificates.some((requirement) => requirement.issuerRole === p.issuerRole))).map((p) => (
            <button key={p.partyId} data-testid={`role-${p.partyId}`} onClick={() => login.mutate(p)}
              className="rounded-xl border border-stone-200 bg-white p-4 text-left shadow-sm transition hover:border-bark-600 hover:shadow">
              <div className="font-medium text-stone-800">{p.label}</div>
              <div className="mt-1 font-mono text-xs text-stone-500">{p.role} · {p.partyId}</div>
            </button>
          ))}
        </div>
        <ErrorText error={login.error} />
        <Card title="Demo setup" aside={<Button variant="ghost" data-testid="setup-issuers-btn" onClick={() => setup.mutate()} disabled={setup.isPending || rulebook.isLoading}>Create demo issuers</Button>}>
          <p className="text-sm text-stone-600">Run once on a fresh database: creates EDB-SIM and SLSI-SIM with their keys on (mock) Cardano.</p>
          {setupMsg && <p data-testid="setup-issuers-status" className="mt-2 text-sm text-leaf-700">{setupMsg}</p>}
          <ErrorText error={setup.error ?? rulebook.error} />
        </Card>
      </div>
      <aside className="space-y-4">
        <Card title="Backend">
          {health.data ? (
            <p data-testid="backend-health" className="text-sm">Connected · Midnight <b>{health.data.chain.midnight}</b> · Cardano <b>{health.data.chain.cardano}</b></p>
          ) : (
            <p className="text-sm text-red-700">{health.isLoading ? 'Checking…' : 'Not reachable. Start it with pnpm --filter @cop/backend dev'}</p>
          )}
        </Card>
        <Card title="The full flow">
          <ol className="space-y-2 text-sm">
            {STEPS.map(([who, what], i) => (
              <li key={i} className="flex gap-2">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-bark-100 text-xs font-medium text-bark-800">{i + 1}</span>
                <span><b>{who}:</b> {what}</span>
              </li>
            ))}
          </ol>
        </Card>
      </aside>
    </div>
  );
}
