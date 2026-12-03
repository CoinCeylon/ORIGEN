import { describe, expect, it } from 'vitest';
import {
  RULEBOOKS,
  REASON_CODES,
  REASON_TEXT,
  BatchRequest,
  overallResult,
  type CheckResult,
} from '../src';

const check = (state: CheckResult['state']): CheckResult => ({
  name: 'x',
  layer: 'origin',
  state,
  reasonCode: 'ORIGIN_OK',
  detail: '',
});

describe('rulebooks', () => {
  it('cinnamon v1 parses and has five GI districts', () => {
    expect(RULEBOOKS.cinnamon?.districts).toHaveLength(5);
  });
});

describe('reason codes', () => {
  it('every code has plain-language text', () => {
    for (const code of REASON_CODES) expect(REASON_TEXT[code]).toBeTruthy();
  });
});

describe('BatchRequest', () => {
  it('rejects more than 10 deliveries', () => {
    const r = BatchRequest.safeParse({
      batchId: 'CC-2026-001', product: 'cinnamon', weightG: 1000, destination: 'DE',
      deliveryIds: Array.from({ length: 11 }, (_, i) => `d${i}`), certificateIds: [],
    });
    expect(r.success).toBe(false);
  });
  it('rejects fractional grams', () => {
    const r = BatchRequest.safeParse({
      batchId: 'CC-2026-001', product: 'cinnamon', weightG: 10.5, destination: 'DE',
      deliveryIds: ['d1'], certificateIds: [],
    });
    expect(r.success).toBe(false);
  });
});

describe('overallResult', () => {
  it('all valid => satisfied', () => expect(overallResult([check('valid')])).toBe('satisfied'));
  it('any insufficient => manual_review', () =>
    expect(overallResult([check('valid'), check('insufficient_evidence')])).toBe('manual_review'));
  it('any failed beats insufficient => not_satisfied', () =>
    expect(overallResult([check('insufficient_evidence'), check('failed')])).toBe('not_satisfied'));
});
