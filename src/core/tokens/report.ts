import * as z from 'zod/mini';
import { REPORT_VERSION } from '../report-version.js';
import { described } from '../schema-parts.js';

const paths = z.array(z.string());

/** The JSON line of `tokens validate --json` and `tokens import --json`. */
export const tokensReport = z.strictObject({
  reportVersion: z.literal(REPORT_VERSION),
  command: z.enum(['tokens validate', 'tokens import']),
  root: z.string(),
  file: z.string(),
  changes: described(
    z.nullable(
      z.strictObject({
        added: paths,
        changed: paths,
        kept: paths,
        following: paths,
        clashes: paths,
        unfit: paths,
      }),
    ),
    'Paths of tokens, escaped and cut, or null for validate. The file keeps the kept ones as they are; the following ones too, but they have a new value, since they refer to or inherit a changed one. Clashes and unfit ones were not imported: a clash is a token in one file and a group in the other, or holds another token; an unfit one would get another type or value in this file.',
  ),
  understood: described(z.int(), 'How many tokens pass the check, for import after it.'),
  problems: z.array(
    z.strictObject({
      path: z.string(),
      line: z.nullable(z.int()),
      severity: z.enum(['error', 'warning']),
      problem: z.string(),
    }),
  ),
  applied: described(
    z.nullable(
      z.strictObject({
        changed: z.boolean(),
        backup: z.optional(z.string()),
        warnings: z.array(z.string()),
      }),
    ),
    'What the apply did, or null when nothing was applied.',
  ),
  exitCode: described(
    z.union([z.literal(0), z.literal(1), z.literal(2)]),
    '1 when validate finds an error; 2 when import leaves an error, a clash or an unfit token to review; else 0.',
  ),
});

/** What a `tokens` command says as one JSON line. */
export type TokensReport = z.output<typeof tokensReport>;
