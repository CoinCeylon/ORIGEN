import type { ReasonCode } from '@cop/shared';

/**
 * A business-rule failure with a stable reason code from @cop/shared.
 * Domain and application code throw this; the API turns it into a 422 response.
 */
export class DomainError extends Error {
  constructor(
    public readonly code: ReasonCode,
    message: string,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}
