import type { Rulebook } from '@cop/shared';
import { StatusBadge } from '@/components/StatusBadge';

export type ServerCheck = { ok: boolean; reasons: string[] };

/**
 * Live capacity check beside the registration form. The expected range is a browser-side hint from the
 * rulebook (land acres × aiYieldRefKgPerAcre low…high); the server's AI check makes the decision.
 */
export function CapacityPanel({ rulebook, districtId, acres, claimedKg, server }: {
  rulebook?: Rulebook; districtId: number; acres: number; claimedKg: number; server: ServerCheck | null;
}) {
  const ref = rulebook?.aiYieldRefKgPerAcre.find((r) => r.district === districtId);
  const districtName = rulebook?.districts.find((d) => d.id === districtId)?.name ?? `district ${districtId}`;
  const hasLand = Number.isFinite(acres) && acres > 0;
  const hasClaim = Number.isFinite(claimedKg) && claimedKg > 0;
  const low = ref && hasLand ? Math.round(acres * ref.low) : null;
  const high = ref && hasLand ? Math.round(acres * ref.high) : null;
  const inRange = low !== null && high !== null && hasClaim ? claimedKg >= low && claimedKg <= high : null;

  const scaleMax = Math.max(high ? high * 1.4 : 0, hasClaim ? claimedKg * 1.1 : 0, 1);
  const pct = (kg: number) => `${Math.min(100, Math.max(0, (kg / scaleMax) * 100))}%`;

  return (
    <section aria-labelledby="capacity-title"
      className={`rounded-[10px] border bg-white p-[18px] ${inRange === false ? 'border-saffron bg-saffron-soft/40' : 'border-quill/60 bg-quill-soft/30'}`}>
      <h2 id="capacity-title" className="font-display text-base font-semibold text-ink">Capacity check</h2>
      <p className="mt-2">
        <span className="font-display text-3xl font-semibold text-ink">{hasClaim ? `${claimedKg.toLocaleString()} kg` : '—'}</span>
        <span className="ml-2 text-sm text-muted">claimed</span>
      </p>

      {low !== null && high !== null ? (
        <>
          <p className="mt-1 text-xs text-muted">
            Expected for {acres} acre{acres === 1 ? '' : 's'} in {districtName}: {low.toLocaleString()} to {high.toLocaleString()} kg
          </p>
          <div className="relative mt-4 h-2.5 rounded-full bg-line" aria-hidden>
            <span className="absolute inset-y-0 rounded-full bg-leaf/30" style={{ left: pct(low), width: `calc(${pct(high)} - ${pct(low)})` }} />
            {hasClaim && <span className="absolute -top-1.5 h-5.5 w-1.5 -translate-x-1/2 rounded-full bg-ink" style={{ left: pct(claimedKg) }} />}
          </div>
          <div className="mt-1 flex justify-between text-[11px] text-muted" aria-hidden>
            <span>0</span><span>expected range</span><span>{Math.round(scaleMax).toLocaleString()} kg</span>
          </div>
          {inRange !== null && (
            <p className="mt-3">
              {inRange
                ? <StatusBadge value="valid" label="within the expected range" />
                : <StatusBadge value="ai_flag" label={claimedKg > high ? 'above the expected range' : 'below the expected range'} />}
            </p>
          )}
        </>
      ) : (
        <p className="mt-1 text-xs text-muted">Enter the land size and district to see the expected range.</p>
      )}

      <p className="mt-3 text-xs text-muted">
        This is a guide. The AI check on the server decides; if it flags the claim, an override reason is required before registering.
      </p>

      {server && (
        <div role="status" className="mt-4 border-t border-line pt-3 text-xs">
          <p className="font-semibold text-ink">AI check on the server: {server.ok ? 'passed' : 'flagged'}</p>
          {server.reasons.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-ink-2">{server.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
          )}
        </div>
      )}
    </section>
  );
}
