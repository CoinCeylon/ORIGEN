'use client';
import { useId } from 'react';

export type SealTone = 'ok' | 'no' | 'review';

const TONES: Record<SealTone, { color: string; soft: string; ring: string }> = {
  ok: { color: 'var(--color-leaf)', soft: 'var(--color-leaf-soft)', ring: 'Origin proven' },
  no: { color: 'var(--color-chili)', soft: 'var(--color-chili-soft)', ring: 'Not verified' },
  review: { color: 'var(--color-saffron)', soft: 'var(--color-saffron-soft)', ring: 'Needs review' },
};

const R_TEXT = 76;
const CIRCUMFERENCE = 2 * Math.PI * R_TEXT;

/**
 * Round verification seal, like a stamp on an export document. The ring text (result · product · year · batch)
 * is set on a circular path with textLength so it always fills the ring exactly once.
 */
export function Seal({ tone, product, year, batchId, size = 140, ringText }: {
  tone: SealTone; product: string; year: string | number; batchId: string; size?: number; ringText?: string;
}) {
  const pathId = `seal-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const t = TONES[tone];
  const text = `${ringText ?? t.ring} · ${product} · ${year} · ${batchId} · `;
  // Shrink the type for long ring texts so letters are not squashed together.
  const fontSize = Math.min(15, (CIRCUMFERENCE / text.length) * 1.75);
  return (
    <svg width={size} height={size} viewBox="0 0 200 200" role="img"
      aria-label={`${ringText ?? t.ring}: ${product}, ${year}, batch ${batchId}`} className="shrink-0">
      <defs>
        {/* Starts at 9 o'clock and runs clockwise. */}
        <path id={pathId} d={`M ${100 - R_TEXT},100 a ${R_TEXT},${R_TEXT} 0 1,1 ${R_TEXT * 2},0 a ${R_TEXT},${R_TEXT} 0 1,1 -${R_TEXT * 2},0`} />
      </defs>
      <circle cx="100" cy="100" r="96" fill="white" stroke={t.color} strokeWidth="4" />
      <circle cx="100" cy="100" r="60" fill="none" stroke={t.color} strokeWidth="1.5" strokeDasharray="4 4" />
      <text fill={t.color} fontSize={fontSize} fontWeight={600} style={{ fontFamily: 'var(--font-display)' }} dominantBaseline="central">
        <textPath href={`#${pathId}`} textLength={CIRCUMFERENCE - 2} lengthAdjust="spacing">{text}</textPath>
      </text>
      <circle cx="100" cy="100" r="46" fill={t.soft} stroke={t.color} strokeWidth="3" />
      <SealIcon tone={tone} color={t.color} />
    </svg>
  );
}

function SealIcon({ tone, color }: { tone: SealTone; color: string }) {
  const stroke = { fill: 'none', stroke: color, strokeWidth: 9, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  if (tone === 'ok') return <path d="M78 101 L94 117 L124 85" {...stroke} />;
  if (tone === 'no') return <path d="M82 82 L118 118 M118 82 L82 118" {...stroke} />;
  return (
    <text x="100" y="102" textAnchor="middle" dominantBaseline="central" fill={color} fontSize="52" fontWeight={700}
      style={{ fontFamily: 'var(--font-display)' }}>?</text>
  );
}
