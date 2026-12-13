/** Round brand mark: a cinnamon quill inside a seal ring. `tone` sets the ring colour for dark or light backgrounds. */
export function BrandMark({ size = 28, tone = 'dark' }: { size?: number; tone?: 'dark' | 'light' }) {
  const ring = tone === 'light' ? '#ffffff' : 'var(--color-ink)';
  const quill = tone === 'light' ? '#f3c6a5' : 'var(--color-quill)';
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden focusable="false">
      <circle cx="16" cy="16" r="14" fill="none" stroke={ring} strokeWidth="2.2" />
      <path d="M9.5 22.5 C 12 16, 16 11.5, 23 10" fill="none" stroke={quill} strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
