export interface PrivacyScanInput {
  producers: { producerCode: string; growerPhone: string }[];
  deliveries: { grams: number }[];
  cardanoRecords: unknown[];
  midnightBatches: unknown[];
}

export interface PrivacyFinding {
  target: 'cardano' | 'midnight';
  kind: 'producer_code' | 'phone_number' | 'delivery_grams';
  match: string;
}

export function scanPublicData(input: PrivacyScanInput): PrivacyFinding[] {
  const findings: PrivacyFinding[] = [];
  const phoneRegex = /\+94\d{7,}/;

  const scanTarget = (target: 'cardano' | 'midnight', items: unknown[]) => {
    for (const item of items) {
      const serialized = JSON.stringify(item);

      if (phoneRegex.test(serialized)) {
        const m = serialized.match(phoneRegex);
        if (m) findings.push({ target, kind: 'phone_number', match: m[0] });
      }

      for (const p of input.producers) {
        if (p.producerCode && serialized.includes(p.producerCode)) {
          findings.push({ target, kind: 'producer_code', match: p.producerCode });
        }
        if (p.growerPhone && serialized.includes(p.growerPhone)) {
          findings.push({ target, kind: 'phone_number', match: p.growerPhone });
        }
      }

      for (const d of input.deliveries) {
        const gramRegex = new RegExp(`\\b${d.grams}\\b`);
        if (gramRegex.test(serialized)) {
          findings.push({ target, kind: 'delivery_grams', match: String(d.grams) });
        }
      }
    }
  };

  scanTarget('cardano', input.cardanoRecords);
  scanTarget('midnight', input.midnightBatches);
  return findings;
}