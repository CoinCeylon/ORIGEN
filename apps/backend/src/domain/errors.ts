import type { ReasonCode } from '@cop/shared';

/**
 * A business-rule failure with a stable reason code from @cop/shared.
 * Domain and application code throw this; the API turns it into a 422 response.
 */
/** Codes for request problems that are not origin/cert/batch failures. */
export type AppCode = 'NOT_FOUND' | 'DUPLICATE' | 'AI_REVIEW_REQUIRED' | 'BAD_STATE';

export class DomainError extends Error {
  constructor(
    public readonly code: ReasonCode | AppCode,
    message: string,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}
