import { describe, expect, it } from 'vitest';
import {
  RULEBOOKS,
  Rulebook,
  REASON_CODES,
  REASON_TEXT,
  BatchRequest,
  ScoreDeliveryRequest,
  ScoreDeliveryResponse,
  ProposeDeliveryResponse,
  AiFlag,
  Alert,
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
  it('accepts optional harvestMonths 1..12 and rejects out-of-range months', () => {
    const base = RULEBOOKS.cinnamon!;
    expect(Rulebook.safeParse({ ...base, harvestMonths: [1, 5, 6, 12] }).success).toBe(true);
    expect(Rulebook.safeParse({ ...base, harvestMonths: [0, 6] }).success).toBe(false);
    expect(Rulebook.safeParse({ ...base, harvestMonths: [13] }).success).toBe(false);
    expect(Rulebook.safeParse({ ...base, harvestMonths: [5.5] }).success).toBe(false);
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

describe('AI scoring and alerts', () => {
  const validScoreReq = {
    producerCode: 'GL-0001',
    districtId: 0,
    capacityKg: 500,
    deliveryKg: 120,
    date: '2026-12-01',
    collectorId: 'COL-01',
    priorDeliveries: [{ deliveryKg: 80, date: '2026-06-15' }],
  };

  it('parses valid ScoreDeliveryRequest and rejects unknown or invalid fields', () => {
    expect(ScoreDeliveryRequest.safeParse(validScoreReq).success).toBe(true);
    expect(ScoreDeliveryRequest.safeParse({ ...validScoreReq, growerPhone: '+94770000000' }).success).toBe(false);
    expect(ScoreDeliveryRequest.safeParse({ ...validScoreReq, deliveryKg: 0 }).success).toBe(false);
    expect(ScoreDeliveryRequest.safeParse({ ...validScoreReq, date: '12/01/2026' }).success).toBe(false);
  });

  it('parses ScoreDeliveryResponse and AiFlag, rejecting out-of-range scores', () => {
    const flag = { type: 'off_season', reason: 'Delivery falls outside harvest months.' };
    expect(AiFlag.safeParse(flag).success).toBe(true);
    expect(ScoreDeliveryResponse.safeParse({ score: 0.75, flags: [flag] }).success).toBe(true);
    expect(ScoreDeliveryResponse.safeParse({ score: 1.2, flags: [] }).success).toBe(false);
    expect(ScoreDeliveryResponse.safeParse({ score: -0.1, flags: [] }).success).toBe(false);
  });

  it('parses ProposeDeliveryResponse and rejects invalid status or remainingPct', () => {
    expect(
      ProposeDeliveryResponse.safeParse({
        deliveryId: 'd-1',
        status: 'pending',
        remainingPct: 76,
        aiFlags: [{ type: 'spike', reason: 'More than 3x median.' }],
      }).success,
    ).toBe(true);
    expect(
      ProposeDeliveryResponse.safeParse({
        deliveryId: 'd-1',
        status: 'unknown',
        remainingPct: 76,
        aiFlags: [],
      }).success,
    ).toBe(false);
    expect(
      ProposeDeliveryResponse.safeParse({
        deliveryId: 'd-1',
        status: 'pending',
        remainingPct: 105,
        aiFlags: [],
      }).success,
    ).toBe(false);
  });

  it('parses Alert and rejects invalid score or empty reason', () => {
    const alert = {
      id: 'alert-1',
      type: 'spike',
      targetKind: 'delivery',
      targetId: 'd-1',
      score: 0.8,
      reason: 'More than 3x median.',
      reviewed: false,
      createdAt: '2026-12-12T12:00:00Z',
    };
    expect(Alert.safeParse(alert).success).toBe(true);
    expect(Alert.safeParse({ ...alert, score: 1.5 }).success).toBe(false);
    expect(Alert.safeParse({ ...alert, reason: '' }).success).toBe(false);
  });
});
