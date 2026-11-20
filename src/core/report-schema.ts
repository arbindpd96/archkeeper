import * as z from 'zod/mini';
import { PLAN_GROUPS } from './plan-summary.js';
import { OP_KINDS } from './plan-types.js';
import { described, STACKS } from './schema-parts.js';

const op = z.strictObject({
  kind: z.enum(OP_KINDS),
  path: z.string(),
  entry: z.optional(z.string()),
  reason: z.string(),
});

const plan = described(
  z.array(z.strictObject({ path: z.string(), group: z.enum(PLAN_GROUPS), ops: z.array(op) })),
  'Each path the run plans, grouped as create, modify, conflict (a sidecar) or skip, with its operations and why.',
);

const applied = described(
  z.nullable(
    z.strictObject({
      changed: z.boolean(),
      backup: z.optional(z.string()),
      warnings: z.array(z.string()),
    }),
  ),
  'What the apply did, or null when nothing was applied: a dry run, a check, or a --restore with nothing to put back.',
);

const exitCode = described(
  z.union([z.literal(0), z.literal(1), z.literal(2)]),
  '0 done, a dry run or nothing to change; 1 only from update --check, when the apply would change something; 2 done with sidecars to review, or with what uninstall kept. On an error --json prints no line: stdout stays empty, the error goes to stderr, and the exit code is 1.',
);

const update = z.strictObject({
  command: z.literal('update'),
  root: z.string(),
  dryRun: z.boolean(),
  check: z.boolean(),
  restore: described(z.nullable(z.string()), 'The path --restore named, or null.'),
  kit: described(
    z.strictObject({ from: z.nullable(z.string()), to: z.string() }),
    'The kit version that wrote the lock, null without one, and the running one.',
  ),
  preset: z.string(),
  stack: z.array(z.enum(STACKS)),
  modules: z.array(z.string()),
  dropped: described(
    z.array(z.strictObject({ id: z.string(), reason: z.string() })),
    'Each module the resolver leaves out, with why.',
  ),
  plan,
  config: z.strictObject({ path: z.string(), changed: z.boolean() }),
  sidecars: described(
    z.array(z.string()),
    'Every sidecar waiting for review, from this run or an earlier one.',
  ),
  warnings: z.array(z.string()),
  applied,
  nextSteps: z.array(z.string()),
  exitCode,
});

const uninstall = z.strictObject({
  command: z.literal('uninstall'),
  root: z.string(),
  dryRun: z.boolean(),
  force: described(
    z.boolean(),
    'Whether the run also removes the kit files, blocks and entries the user changed.',
  ),
  plan,
  kept: described(
    z.array(z.strictObject({ path: z.string(), entry: z.optional(z.string()), reason: z.string() })),
    'What uninstall keeps and lists, with why: what the user changed, files the kit never wrote or the user added to a kit folder, edited sidecars and lock entries no manifest could own.',
  ),
  applied,
  exitCode,
});

/**
 * The one JSON line `update --json` and `uninstall --json` print (#40, #41), discriminated by `command`, exported
 * to `schema/report.schema.json`, which ships; #43's end-to-end test reads both.
 */
export const reportSchema = z.discriminatedUnion('command', [update, uninstall]).register(z.globalRegistry, {
  title: 'Command report',
  description: 'What update or uninstall did, as the one JSON line --json prints.',
});

/** One command report. */
export type CommandReport = z.output<typeof reportSchema>;
