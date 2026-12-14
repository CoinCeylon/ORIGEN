import { REASON_TEXT, type CheckResult } from '@cop/shared';
import { displayCheckName } from '@/lib/certificates';

/**
 * One row per check. Colour + icon + words for every state (design §12.2: never colour alone).
 * Valid rows keep their state word for screen readers only; every other state shows it.
 */
const STATE: Record<CheckResult['state'], { icon: string; words: string; dot: string; text: string }> = {
  valid: { icon: '✓', words: 'valid', dot: 'bg-leaf text-white', text: 'text-leaf' },
  expired: { icon: '⏱', words: 'expired', dot: 'bg-saffron text-white', text: 'text-saffron-dark' },
  revoked: { icon: '⊘', words: 'revoked', dot: 'bg-chili text-white', text: 'text-chili' },
  not_applicable: { icon: '≠', words: 'does not apply', dot: 'bg-chili text-white', text: 'text-chili' },
  insufficient_evidence: { icon: '?', words: 'missing evidence', dot: 'bg-saffron text-white', text: 'text-saffron-dark' },
  failed: { icon: '✕', words: 'failed', dot: 'bg-chili text-white', text: 'text-chili' },
};

export function CheckRow({ check, showDetail = check.state !== 'valid' }: { check: CheckResult; showDetail?: boolean }) {
  const s = STATE[check.state];
  const valid = check.state === 'valid';
  const { title, ref } = displayCheckName(check.name);
  // Valid rows: the backend's detail is the most specific line. Other rows: plain reason, then detail.
  const line = valid && check.detail ? check.detail : REASON_TEXT[check.reasonCode];
  return (
    <li data-testid="check-row" data-state={check.state} data-reason={check.reasonCode} className="flex gap-3 py-2.5">
      <span aria-hidden className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold ${s.dot}`}>{s.icon}</span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-ink">
          <span>{title}</span>
          {ref && <span className="text-xs font-normal text-muted">{ref}</span>}
          <span className={valid ? 'sr-only' : `inline-block text-xs font-semibold first-letter:uppercase ${s.text}`}>{s.words}</span>
        </p>
        <p className="mt-0.5 text-xs text-muted">{line}</p>
        {!valid && showDetail && check.detail && <p className="mt-0.5 text-xs text-ink-2">{check.detail}</p>}
      </div>
    </li>
  );
}
