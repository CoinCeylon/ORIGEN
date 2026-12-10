import type { z } from 'zod';

/**
 * Friendlier messages than zod's defaults for the cases users hit in forms.
 * Pass as the second argument of zodResolver: zodResolver(Schema, zodFormErrors).
 */
const error: z.core.$ZodErrorMap = (iss) => {
  if (iss.code === 'invalid_type' && iss.expected === 'number') return 'Enter a number';
  if (iss.code === 'invalid_type' && (iss.input === undefined || iss.input === '')) return 'Required';
  if (iss.code === 'too_small' && iss.minimum === 1 && iss.origin === 'string') return 'Required';
  return undefined;
};

export const zodFormErrors = { error };
