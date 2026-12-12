import { ScoreDeliveryRequest, ScoreDeliveryResponse } from '@cop/shared';
import { z } from 'zod';
import type {
  AnomalyPort, CheckCapacityInput, CheckCapacityResult, ScoreDeliveryResult,
} from '../../application/ports';

const CheckCapacityResponseSchema = z.object({
  ok: z.boolean(),
  expectedRangeKg: z.tuple([z.number(), z.number()]),
  reasons: z.array(z.string()),
});

const AI_UNAVAILABLE_REASON = 'AI unavailable';

/**
 * HTTP client for the Python AI service (services/ai).
 * Strict field whitelists ensure no grower names, phones, keys or secrets ever leave the backend.
 * Any timeout or transport failure degrades gracefully and never blocks a registration or delivery.
 */
export class HttpAnomaly implements AnomalyPort {
  readonly kind = 'real' as const;
  private readonly baseUrl: string;

  constructor(
    baseUrl: string,
    private readonly timeoutMs = 3000,
    private readonly fetchFn: typeof fetch = fetch,
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  private async postJson(path: string, body: unknown): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchFn(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`AI service ${path} returned HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async checkCapacity(input: CheckCapacityInput): Promise<CheckCapacityResult> {
    // Explicit allowlist: never forward growerPhone, producerCode, or any other private field.
    const payload = {
      product: input.product,
      districtId: input.districtId,
      landSizeAcres: input.landSizeAcres,
      claimedCapacityKg: input.claimedCapacityKg,
    };
    try {
      const raw = await this.postJson('/check-capacity', payload);
      return CheckCapacityResponseSchema.parse(raw);
    } catch {
      return { ok: true, expectedRangeKg: [0, 0], reasons: [AI_UNAVAILABLE_REASON] };
    }
  }

  async scoreDelivery(input: ScoreDeliveryRequest): Promise<ScoreDeliveryResult> {
    // Explicit allowlist validated with strict shared schema: no names, phones, secrets or keys.
    const payload = ScoreDeliveryRequest.parse({
      producerCode: input.producerCode,
      districtId: input.districtId,
      capacityKg: input.capacityKg,
      deliveryKg: input.deliveryKg,
      date: input.date,
      collectorId: input.collectorId,
      priorDeliveries: input.priorDeliveries.map((d) => ({
        deliveryKg: d.deliveryKg,
        date: d.date,
      })),
    });
    try {
      const raw = await this.postJson('/score-delivery', payload);
      return ScoreDeliveryResponse.parse(raw);
    } catch {
      return { score: 0, flags: [], reason: AI_UNAVAILABLE_REASON };
    }
  }
}
