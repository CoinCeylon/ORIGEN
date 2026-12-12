import { REASON_TEXT, type CheckResult } from '@cop/shared';

/** One row per check. Colour + icon + text for every state (design §12.2: never colour alone). */
const STATE = {
  valid: { icon: '✓', label: 'Valid', cls: 'border-leaf-100 bg-leaf-50 text-leaf-700' },
  expired: { icon: '⏱', label: 'Expired', cls: 'border-amber-200 bg-amber-50 text-amber-800' },
  revoked: { icon: '⊘', label: 'Revoked', cls: 'border-red-200 bg-red-50 text-red-800' },
  not_applicable: { icon: '≠', label: 'Does not apply', cls: 'border-amber-200 bg-amber-50 text-amber-800' },
  insufficient_evidence: { icon: '?', label: 'Missing evidence', cls: 'border-stone-300 bg-stone-50 text-stone-700' },
  failed: { icon: '✕', label: 'Failed', cls: 'border-red-200 bg-red-50 text-red-800' },
} as const;

export function CheckRow({ check }: { check: CheckResult }) {
  const s = STATE[check.state];
  return (
    <li data-testid="check-row" data-state={check.state} data-reason={check.reasonCode} className={`flex gap-3 rounded-lg border p-3 ${s.cls}`}>
      <span aria-hidden className="mt-0.5 w-5 text-center text-lg leading-none">{s.icon}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="font-medium">{check.name}</span>
          <span className="text-xs font-semibold uppercase tracking-wide">{s.label}</span>
        </div>
        <p className="mt-0.5 text-sm opacity-90">{REASON_TEXT[check.reasonCode]}</p>
        {check.detail && <p className="mt-0.5 text-xs opacity-75">{check.detail}</p>}
      </div>
    </li>
  );
}
