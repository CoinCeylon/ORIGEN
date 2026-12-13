/**
 * One status map for every state in the app (CheckState, delivery, batch, producer, certificate, alert).
 * Colour + icon + words, never colour alone (design §12.2). The DOM text stays lowercase so e2e specs
 * can match it; the first letter is raised with CSS for sentence case.
 */
export type StatusTone = 'ok' | 'warn' | 'bad' | 'none' | 'busy';

const MAP: Record<string, { tone: StatusTone; icon: string }> = {
  // done / good
  valid: { tone: 'ok', icon: '✓' },
  active: { tone: 'ok', icon: '✓' },
  recorded: { tone: 'ok', icon: '✓' },
  published: { tone: 'ok', icon: '✓' },
  confirmed: { tone: 'ok', icon: '✓' },
  satisfied: { tone: 'ok', icon: '✓' },
  transferred: { tone: 'ok', icon: '✓' },
  reviewed: { tone: 'ok', icon: '✓' },
  // needs a person
  manual_review: { tone: 'warn', icon: '!' },
  insufficient_evidence: { tone: 'warn', icon: '!' },
  unreviewed: { tone: 'warn', icon: '!' },
  suspended: { tone: 'warn', icon: '!' },
  ai_flag: { tone: 'warn', icon: '!' },
  expired: { tone: 'warn', icon: '⏱' },
  // failed
  failed: { tone: 'bad', icon: '✕' },
  rejected: { tone: 'bad', icon: '✕' },
  not_satisfied: { tone: 'bad', icon: '✕' },
  failed_proof: { tone: 'bad', icon: '✕' },
  failed_publish: { tone: 'bad', icon: '✕' },
  revoked: { tone: 'bad', icon: '⊘' },
  // neutral
  not_applicable: { tone: 'none', icon: '—' },
  draft: { tone: 'none', icon: '•' },
  // in progress
  pending: { tone: 'busy', icon: '…' },
  validating: { tone: 'busy', icon: '…' },
  proving: { tone: 'busy', icon: '◔' },
  midnight_recorded: { tone: 'busy', icon: '◑' },
  publishing: { tone: 'busy', icon: '◕' },
  publish_retry: { tone: 'busy', icon: '↻' },
};

/** Friendly words for raw values that read badly. Anything not listed shows the raw word with spaces. */
const WORDS: Record<string, string> = {
  manual_review: 'needs review',
  insufficient_evidence: 'needs review',
  not_applicable: 'not applicable',
  midnight_recorded: 'recorded on midnight',
  publish_retry: 'publishing, retrying',
  failed_proof: 'proof failed',
  failed_publish: 'publish failed',
  ai_flag: 'AI flag',
};

export const TONE_CLASS: Record<StatusTone, string> = {
  ok: 'bg-leaf-soft text-leaf',
  warn: 'bg-saffron-soft text-saffron-dark',
  bad: 'bg-chili-soft text-chili',
  none: 'bg-stone-100 text-muted',
  busy: 'bg-ink-soft text-ink-2',
};

export function statusTone(value: string): StatusTone {
  return MAP[value]?.tone ?? 'none';
}

export function StatusBadge({ value, label, className = '' }: { value: string; label?: string; className?: string }) {
  const style = MAP[value] ?? { tone: 'none' as const, icon: '•' };
  const words = label ?? WORDS[value] ?? value.replace(/_/g, ' ');
  return (
    <span data-status={value}
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONE_CLASS[style.tone]} ${className}`}>
      <span aria-hidden>{style.icon}</span>
      <span className="inline-block first-letter:uppercase">{words}</span>
    </span>
  );
}
