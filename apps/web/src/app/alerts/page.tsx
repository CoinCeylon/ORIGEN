'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { Alert } from '@cop/shared';
import { alertsQuery } from '@/lib/alerts';
import { api } from '@/lib/api';
import { focusRing } from '@/lib/styles';
import { DataTable } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { RoleGate } from '@/components/RoleGate';
import { StatusBadge } from '@/components/StatusBadge';
import { Button, Card, EmptyState, ErrorText, LoadingState } from '@/components/ui';

type Tab = 'open' | 'reviewed';

const TYPE_LABEL: Record<string, string> = {
  off_season: 'Off-season delivery',
  spike: 'Volume spike',
  at_limit: 'Near capacity limit',
  capacity_range: 'Over registered capacity',
  grower_rejected: 'Grower rejected SMS',
  delivery_anomaly: 'Delivery anomaly',
};

/** Score badge: colour + number + words. High scores (0.9 and above) are chili, the rest saffron. */
function ScoreBadge({ score }: { score: number }) {
  const high = score >= 0.9;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${high ? 'bg-chili-soft text-chili' : 'bg-saffron-soft text-saffron-dark'}`}>
      <span aria-hidden>{high ? '!!' : '!'}</span>
      {score.toFixed(2)}
      <span className="sr-only">{high ? ', high' : ', medium'}</span>
    </span>
  );
}

/** "Today 09:51", "Yesterday 17:20", or "12 Dec 09:51". */
function when(iso: string): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOfDay(new Date()) - startOfDay(d)) / 86_400_000);
  if (days === 0) return `Today ${time}`;
  if (days === 1) return `Yesterday ${time}`;
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${time}`;
}

/** Long ids (UUIDs) are shortened; short codes are shown whole. */
const shortId = (id: string) => (id.length > 14 ? `${id.slice(0, 8)}…` : id);

export default function AlertsPage() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('open');
  const open = useQuery(alertsQuery(false));
  const reviewed = useQuery(alertsQuery(true));
  const current = tab === 'open' ? open : reviewed;

  const review = useMutation({
    mutationFn: (id: string) => api.reviewAlert(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['alerts'] }),
  });

  const tabs: { key: Tab; label: string; testid: string; count?: number }[] = [
    { key: 'open', label: 'Open', testid: 'alerts-filter-unreviewed', count: open.data?.length },
    { key: 'reviewed', label: 'Reviewed', testid: 'alerts-filter-reviewed', count: reviewed.data?.length },
  ];

  return (
    <RoleGate roles={['gi_issuer', 'admin']}>
      <div className="space-y-5">
        <PageHeader title="Alerts"
          description="The AI flags unusual deliveries and registrations with a reason. It never blocks anything; a person reviews." />

        <div role="tablist" aria-label="Alert status" className="flex gap-2">
          {tabs.map((t) => (
            <button key={t.key} type="button" role="tab" data-testid={t.testid} aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${focusRing} ${tab === t.key ? 'bg-brand text-white' : 'bg-ink-soft text-ink-2 hover:bg-line'}`}>
              {t.label}{t.count !== undefined && ` (${t.count})`}
            </button>
          ))}
        </div>

        <Card>
          {current.isLoading ? (
            <LoadingState label="Loading alerts…" />
          ) : current.error ? (
            <ErrorText error={current.error} />
          ) : current.data && current.data.length > 0 ? (
            <div data-testid="alerts-list">
              <DataTable caption={tab === 'open' ? 'Open alerts' : 'Reviewed alerts'} columns={[
                { label: 'Score' }, { label: 'What' }, { label: 'Reason' }, { label: 'When' }, { label: <span className="sr-only">Action</span> },
              ]}>
                {current.data.map((a) => <AlertRow key={a.id} alert={a} onReview={() => review.mutate(a.id)}
                  busy={review.isPending && review.variables === a.id} disabled={review.isPending} />)}
              </DataTable>
            </div>
          ) : (
            <EmptyState message={tab === 'open' ? 'No open alerts. Nothing needs review right now.' : 'No reviewed alerts yet.'} />
          )}
          <ErrorText error={review.error} />
        </Card>
      </div>
    </RoleGate>
  );
}

function AlertRow({ alert: a, onReview, busy, disabled }: { alert: Alert; onReview: () => void; busy: boolean; disabled: boolean }) {
  return (
    <tr data-testid={`alert-row-${a.id}`}>
      <td><ScoreBadge score={a.score} /></td>
      <td>
        <p className="font-semibold capitalize text-ink">{a.targetKind} <span className="normal-case" title={a.targetId}>{shortId(a.targetId)}</span></p>
        <p className="text-xs text-muted">{TYPE_LABEL[a.type] ?? a.type.replace(/_/g, ' ')}</p>
      </td>
      <td className="text-ink-2">{a.reason}</td>
      <td className="whitespace-nowrap text-muted">{when(a.createdAt)}</td>
      <td className="text-right">
        {a.reviewed ? (
          <StatusBadge value="reviewed" />
        ) : (
          <Button type="button" variant="ghost" data-testid={`alert-review-${a.id}`} disabled={disabled} onClick={onReview} className="whitespace-nowrap">
            {busy ? 'Marking…' : 'Mark reviewed'}
          </Button>
        )}
      </td>
    </tr>
  );
}
