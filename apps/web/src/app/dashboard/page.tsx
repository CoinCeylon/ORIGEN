'use client';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useProduct } from '@/lib/ProductContext';
import { PRODUCTS } from '@/lib/products';
import { DataTable } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { StatCard } from '@/components/StatCard';
import { Card, EmptyState, ErrorText, LoadingState } from '@/components/ui';

/** Integer grams from the API, shown as kg (design §1.2: the UI shows kg). */
const kg = (g: number) => `${(g / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })} kg`;

const ROLE_NAME: Record<string, string> = { gi: 'GI issuer', dea: 'DEA issuer', edb: 'EDB role', slsi: 'SLSI role' };

/** Public dashboard (design §12.1): registered capacity vs proven exports, issuer activity. Aggregates only. */
export default function DashboardPage() {
  const { product } = useProduct();
  const productName = PRODUCTS.find((p) => p.id === product)?.name ?? product;
  const dashboard = useQuery({ queryKey: ['dashboard', product], queryFn: () => api.dashboard(product), refetchInterval: 10_000 });
  const d = dashboard.data;
  // Share of registered capacity already proven in published batches; capped at 100% for the bar only.
  const provenPct = d && d.capacityG > 0 ? Math.round((d.provenG / d.capacityG) * 100) : 0;

  return (
    <div className="space-y-5">
      <PageHeader title={`${productName} dashboard`}
        description={`Registered capacity against proven exports for ${d?.periodYear ?? ''}. Totals only: no grower, delivery or price is shown.`} />

      {dashboard.isLoading && <LoadingState label="Loading dashboard…" />}
      <ErrorText error={dashboard.error} />

      {d && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="dashboard-stats">
            <StatCard label="Registered capacity" value={kg(d.capacityG)} sub="Active producer credentials" />
            <StatCard label="Proven exports" value={kg(d.provenG)} sub="Published batches, proved on Midnight" />
            <StatCard label="Producers" value={d.producerCount} sub="Not revoked" />
            <StatCard label="Published batches" value={d.publishedBatchCount}
              sub={d.openAlertCount > 0 ? `${d.openAlertCount} open AI alert${d.openAlertCount === 1 ? '' : 's'}` : 'No open AI alerts'} />
          </div>

          <Card title="Capacity used by exports">
            <div className="flex items-baseline justify-between text-sm">
              <span className="text-muted">{kg(d.provenG)} of {kg(d.capacityG)}</span>
              <span data-testid="dashboard-proven-pct" className="font-semibold text-ink">{provenPct}%</span>
            </div>
            <div className="mt-2 h-3 w-full overflow-hidden rounded-full bg-paper" role="progressbar"
              aria-label="Proven exports as a share of registered capacity" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(provenPct, 100)}>
              <div className={`h-full rounded-full ${provenPct > 100 ? 'bg-red-600' : 'bg-leaf'}`} style={{ width: `${Math.min(provenPct, 100)}%` }} />
            </div>
            <p className="mt-2 text-xs text-muted">
              Exports above registered capacity would point to produce from outside the registered growers.
            </p>
          </Card>

          <Card title="Issuer activity">
            {d.issuers.length === 0 ? <EmptyState message={`No ${productName} producers registered yet.`} /> : (
              <DataTable caption="Issuer activity" columns={[{ label: 'Issuer' }, { label: 'Role' }, { label: 'Credentials', align: 'right' }, { label: 'Revoked', align: 'right' }]}>
                {d.issuers.map((i) => (
                  <tr key={i.issuerId} data-testid={`dashboard-issuer-${i.issuerId}`}>
                    <td className="font-semibold">{i.name}<span className="ml-2 text-xs font-normal text-muted">{i.issuerId}</span></td>
                    <td>{ROLE_NAME[i.role] ?? i.role}</td>
                    <td className="text-right">{i.credentialCount}</td>
                    <td className="text-right">{i.revokedCount}</td>
                  </tr>
                ))}
              </DataTable>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
