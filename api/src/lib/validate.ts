import type { z } from 'zod';
import { badRequest } from './errors.js';

/**
 * Parses untrusted input with a Zod schema. On failure it throws a 400 with
 * a list of field errors, so handlers only ever see typed, validated data.
 */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const fields = result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    throw badRequest('Validation failed', fields);
  }
  return result.data;
}
