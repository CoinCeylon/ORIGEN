'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { RoleGate } from '@/components/RoleGate';
import { Badge, Button, Card, EmptyState, ErrorText, LoadingState, focusRing } from '@/components/ui';

type Filter = 'all' | 'unreviewed' | 'reviewed';

const TYPE_LABEL: Record<string, string> = {
  off_season: 'Off-season delivery',
  spike: 'Volume spike',
  at_limit: 'Near capacity limit',
  capacity_range: 'Over registered capacity',
  grower_rejected: 'Grower rejected SMS',
  delivery_anomaly: 'Delivery anomaly',
};

export default function AlertsPage() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<Filter>('unreviewed');
  const reviewedParam = filter === 'all' ? undefined : filter === 'reviewed';

  const alerts = useQuery({
    queryKey: ['alerts', filter],
    queryFn: () => api.alerts(reviewedParam),
    refetchInterval: 5000,
  });

  const review = useMutation({
    mutationFn: (id: string) => api.reviewAlert(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['alerts'] }),
  });

  return (
    <RoleGate roles={['gi_issuer', 'admin']}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-bark-800">Anomaly &amp; rejection alerts</h1>
            <p className="text-sm text-stone-600">
              AI flags and grower SMS rejections are advisory only — review each alert and decide whether follow-up is needed.
            </p>
          </div>
          <div className="flex gap-1 rounded-lg border border-stone-200 bg-white p-1" role="group" aria-label="Filter alerts">
            {(['unreviewed', 'all', 'reviewed'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                data-testid={`alerts-filter-${tab}`}
                aria-pressed={filter === tab}
                onClick={() => setFilter(tab)}
                className={`rounded-md px-3 py-1 text-xs font-medium capitalize transition ${focusRing} ${
                  filter === tab ? 'bg-bark-600 text-white' : 'text-stone-600 hover:bg-stone-100'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <Card>
          {alerts.isLoading ? (
            <LoadingState label="Loading alerts…" />
          ) : alerts.error ? (
            <ErrorText error={alerts.error} />
          ) : alerts.data && alerts.data.length > 0 ? (
            <ul data-testid="alerts-list" className="divide-y divide-stone-100">
              {alerts.data.map((a) => (
                <li
                  key={a.id}
                  data-testid={`alert-row-${a.id}`}
                  className="flex flex-wrap items-start justify-between gap-4 py-4 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge value={a.reviewed ? 'reviewed' : 'unreviewed'} />
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900">
                        <span aria-hidden>⚠</span>
                        <span>{TYPE_LABEL[a.type] ?? a.type.replace(/_/g, ' ')}</span>
                      </span>
                      <span className="font-mono text-xs text-stone-500">
                        score {Math.round(a.score * 100)}% · {a.targetKind} {a.targetId.slice(0, 8)}…
                      </span>
                    </div>
                    <p className="text-sm text-stone-800">{a.reason}</p>
                    <p className="text-xs text-stone-500">{new Date(a.createdAt).toLocaleString()}</p>
                  </div>
                  <div className="shrink-0">
                    {!a.reviewed && (
                      <Button
                        type="button"
                        variant="ghost"
                        data-testid={`alert-review-${a.id}`}
                        disabled={review.isPending}
                        onClick={() => review.mutate(a.id)}
                      >
                        {review.isPending && review.variables === a.id ? 'Marking…' : 'Mark reviewed'}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              message={
                filter === 'unreviewed'
                  ? 'No unreviewed alerts.'
                  : filter === 'reviewed'
                    ? 'No reviewed alerts yet.'
                    : 'No alerts recorded.'
              }
            />
          )}
          <ErrorText error={review.error} />
        </Card>
      </div>
    </RoleGate>
  );
}
