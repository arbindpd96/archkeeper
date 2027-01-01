import * as z from 'zod/mini';

/** What an apply did, for the `applied` field of a report; null when nothing was applied. */
export const applyResult = z.nullable(
  z.strictObject({
    changed: z.boolean(),
    backup: z.optional(z.string()),
    warnings: z.array(z.string()),
  }),
);
