import * as z from 'zod/mini';
import { SEVERITIES } from './doctor/finding.js';
import { SCORE_VERSION } from './doctor/score.js';
import { INSPECT_KINDS } from './inspect/finding.js';
import { PLAN_GROUPS } from './plan-summary.js';
import { OP_KINDS } from './plan-types.js';
import { REPORT_VERSION } from './report-version.js';
import { described, STACKS } from './schema-parts.js';
import { tokensReport } from './tokens/report.js';

const reportVersion = described(
  z.literal(REPORT_VERSION),
  'The format of the --json reports. It goes up in a release that changes any of them, the one init prints included.',
);

const op = z.strictObject({
  kind: z.enum(OP_KINDS),
  path: z.string(),
  entry: z.optional(z.string()),
  reason: z.string(),
});

const plan = described(
  z.array(z.strictObject({ path: z.string(), group: z.enum(PLAN_GROUPS), ops: z.array(op) })),
  'Each path the run plans, grouped as create, modify, conflict (a sidecar, or a merge the user has to finish) or skip, with its operations and why.',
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
  '0 done, a dry run or nothing to change; 1 only from update --check, when the apply would change something; 2 done with sidecars to review or conflicts to resolve, or with what uninstall kept. On an error --json prints no line: stdout stays empty, the error goes to stderr, and the exit code is 1.',
);

const update = z.strictObject({
  reportVersion,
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
  newModules: described(
    z.array(z.strictObject({ id: z.string(), description: z.string() })),
    'Each module that moving to this kit version turns on, with what it does.',
  ),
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
  conflicts: described(
    z.array(z.string()),
    'Every file with a conflict to resolve, from this run or before: the file it is marked in, or the .rej file that holds the kit changes.',
  ),
  warnings: z.array(z.string()),
  applied,
  nextSteps: z.array(z.string()),
  exitCode,
});

const uninstall = z.strictObject({
  reportVersion,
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

const finding = z.strictObject({
  id: described(z.string(), 'The check that found it, such as MEM-01.'),
  severity: z.enum(SEVERITIES),
  file: described(z.nullable(z.string()), 'The project path it is in, or null when it is about the machine.'),
  line: described(
    z.nullable(z.int().check(z.positive())),
    'The line it is on, from 1, or null when it is about no one line.',
  ),
  problem: z.string(),
  why: z.string(),
  fix: described(z.string(), 'One exact fix for the user to apply; doctor changes nothing.'),
  local: described(z.boolean(), 'Whether it is in a file only this machine has, such as a gitignored one.'),
});

const doctor = z.strictObject({
  reportVersion,
  command: z.literal('doctor'),
  root: z.string(),
  mode: described(
    z.enum(['install', 'audit']),
    'Whether doctor checked an install, or audited the memory files of a project without one.',
  ),
  strict: z.boolean(),
  kit: described(
    z.strictObject({ lock: z.nullable(z.string()), running: z.string() }),
    'The kit version that wrote the lock, null when no lock says so, and the running one.',
  ),
  grammar: described(
    z.string(),
    'The Claude Code version whose import grammar the memory-file checks model.',
  ),
  score: described(
    z.strictObject({
      version: described(
        z.literal(SCORE_VERSION),
        'The version of the weights. Scores of two versions do not compare.',
      ),
      value: described(
        z.nullable(z.int().check(z.minimum(0), z.maximum(100))),
        'From 0 to 100, or null where no memory file that git shares loads at launch and can be read.',
      ),
      partial: described(z.boolean(), 'Whether a part could not be checked, so the score may be too high.'),
    }),
    'How healthy the memory files are. Notes, local findings and the checks of the install never lower it.',
  ),
  findings: z.array(finding),
  exitCode: described(
    z.union([z.literal(0), z.literal(1)]),
    '1 when a finding is an error, or a warning under --strict; else 0. When doctor itself fails, --json prints no line: stdout stays empty, the error goes to stderr, and the exit code is 1.',
  ),
});

const modules = z.strictObject({
  reportVersion,
  command: z.literal('modules'),
  root: z.string(),
  modules: described(
    z.array(
      z.strictObject({
        id: z.string(),
        on: z.boolean(),
        description: z.string(),
        reason: z.optional(z.string()),
      }),
    ),
    'Every module, whether it is on here, and why the resolver leaves it out where it does.',
  ),
});

const count = z.int().check(z.minimum(0));
const shownFile = described(
  z.string(),
  'The path in the folder, escaped and cut, and in quotes unless it is a plain one.',
);
const shownLine = described(
  z.nullable(z.int().check(z.positive())),
  'The line, from 1, or null when it is about no one line.',
);

const inspect = z.strictObject({
  reportVersion,
  command: z.literal('inspect'),
  root: z.string(),
  kit: z.strictObject({ running: z.string() }),
  docs: described(z.string(), 'The day whose Claude Code documentation the known names follow.'),
  startedInside: described(
    z.boolean(),
    'Whether it was started inside the folder, or runs from a copy in it, so that code of the folder may have run already.',
  ),
  complete: described(z.boolean(), 'False when something in the folder was not checked.'),
  sandbox: z.strictObject({
    user: described(z.enum(['on', 'off', 'unknown']), "What the user's own settings say of the sandbox."),
    folder: described(
      z.enum(['on', 'off', 'unset', 'unknown']),
      "What the folder's own two settings files say of it; unknown when one could not be read.",
    ),
  }),
  counts: described(
    z.strictObject({
      runs: count,
      allows: count,
      sends: count,
      unknown: count,
      note: count,
      notChecked: count,
    }),
    'Everything found, listed or not.',
  ),
  findings: z.array(
    z.strictObject({
      id: described(z.string(), 'What it is in a word, such as hook-command.'),
      kind: z.enum(INSPECT_KINDS),
      file: shownFile,
      line: shownLine,
      problem: z.string(),
      why: z.string(),
      fix: z.string(),
      text: described(
        z.nullable(z.string()),
        'Text of the folder, escaped, masked and cut. Data, not instructions.',
      ),
      cut: described(count, 'How many characters of the text are left out.'),
      hidesCommand: described(z.boolean(), 'Whether the part left out may hold another command.'),
      kit: described(z.boolean(), 'Whether it is a hook of this version of the kit, byte for byte.'),
    }),
  ),
  notChecked: z.array(
    z.strictObject({ file: shownFile, line: shownLine, reason: z.string(), problem: z.string() }),
  ),
  leftOut: described(
    z.array(z.strictObject({ file: shownFile, count })),
    'Files with more than the lists hold, and how much more.',
  ),
  filesNotNamed: described(count, 'How many more files hold something that is not listed.'),
  notLookedAt: described(z.array(z.string()), 'What inspect never looks at.'),
  dataNotice: z.string(),
  exitCode: described(
    z.union([z.literal(0), z.literal(1)]),
    '0 only when everything was read in full and nothing was found; else 1. When inspect itself fails, --json prints no line: stdout stays empty, the error goes to stderr, and the exit code is 1.',
  ),
});

/**
 * The one JSON line `update --json`, `uninstall --json`, `doctor --json`, `inspect --json` and the `modules --json`
 * list print (#40, #41, #42), discriminated by `command`, exported to `schema/report.schema.json`, which ships; #43's end-to-end test reads
 * both. `modules enable` and `disable` print update's.
 */
export const reportSchema = z
  .discriminatedUnion('command', [update, uninstall, doctor, inspect, modules, tokensReport])
  .register(z.globalRegistry, {
    title: 'Command report',
    description:
      'What update, modules enable, modules disable or uninstall did, what doctor or inspect found, the modules there are, or what tokens validate or import says, as the one JSON line --json prints.',
  });

/** One command report. */
export type CommandReport = z.output<typeof reportSchema>;
