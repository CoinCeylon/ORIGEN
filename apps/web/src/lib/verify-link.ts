/**
 * Turns scanned QR text or typed input into a batch ID. The QR holds the full verify URL
 * (design §12.2: https://<host>/verify/CC-2026-001); a bare batch ID is accepted too.
 * Only the ID is used and we always navigate inside this app, so a QR pointing at another host
 * cannot send the buyer off-site.
 */
const BATCH_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export function batchIdFrom(text: string): string | null {
  const raw = text.trim();
  if (!raw) return null;
  let candidate = raw;
  if (/^https?:\/\//i.test(raw)) {
    try {
      const m = new URL(raw).pathname.match(/\/verify\/([^/]+)\/?$/);
      if (!m) return null;
      candidate = decodeURIComponent(m[1]!);
    } catch {
      return null;
    }
  }
  return BATCH_ID.test(candidate) && candidate !== 'scan' ? candidate : null;
}

export const verifyPath = (batchId: string) => `/verify/${encodeURIComponent(batchId)}`;
