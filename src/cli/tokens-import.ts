import { realpathSync } from 'node:fs';
import path from 'node:path';
import { WORDS } from '../core/command-words.js';
import { STRICT_UTF8 } from '../core/doctor/memory-file.js';
import { exactHash } from '../core/hash.js';
import { shownPath } from '../core/shown.js';
import type { Plan } from '../core/plan.js';
import { quoted } from '../core/text.js';
import { type ImportPlan, planImport } from '../core/tokens/import.js';
import { MAX_TOKEN_TEXT } from '../core/tokens/misread.js';
import type { TokensReport } from '../core/tokens/report.js';
import { isInside } from '../system/project.js';
import { applyPlan, type ApplyResult, applyWrites } from './apply.js';
import { CANCELLED, type Cancelled } from './cancelled.js';
import type { Session } from './context.js';
import { confirmApply } from './asking.js';
import { type Reporter, sayDiffs } from './reporter.js';
import { readFileBytes } from './project-files.js';
import { type Run, startRun } from './run.js';
import {
  checkedTokens,
  finished,
  hasError,
  problemLines,
  projectTokens,
  refuseFile,
  sayCount,
  sayFirst,
  TOKENS_FILE,
} from './tokens-file.js';
import { DESIGN_FILE, renewedTable, type TokensWrite } from './tokens-table.js';

const COMMAND = `${WORDS.design} import`;

/** The flags of `design import` itself. */
export interface ImportFlags {
  readonly dryRun?: boolean;
}

type Changes = NonNullable<TokensReport['changes']>;

const TITLES: Readonly<Record<keyof Changes, string>> = {
  added: 'Added',
  changed: 'Changed',
  kept: 'Kept as they are in the file',
  following: 'Kept as they are written, but with a new value, since they follow a changed token',
  clashes: 'Not imported, a token in one file and a group in the other, or with another token in it',
  unfit: 'Not imported, since a token would get another type or value in this file',
};

/** The project, and the folder the command was started in, from which a person names a file. */
interface Folders {
  readonly root: string;
  readonly rootReal: string;
  readonly cwd: string;
}

/** The token file as it is and as the import would leave it, with the plan that also renews the table made from it. */
interface Rewrite extends TokensWrite {
  readonly plan: Plan | undefined;
}

function refuseExport(file: string, problem: string): never {
  return refuseFile(
    quoted(file),
    `${problem}, so nothing was written`,
    'name a file your design tool exported',
  );
}

// The person names the file, so it may be anywhere; but a link in the project may be someone else's.
function leadsOut(absolute: string, real: string, { root, rootReal }: Folders): boolean {
  const folder = realpathSync.native(path.dirname(absolute));
  return (isInside(root, absolute) || isInside(rootReal, folder)) && !isInside(rootReal, real);
}

function exportBytes(file: string, folders: Folders): Buffer | undefined {
  try {
    const absolute = path.resolve(folders.cwd, file);
    const real = realpathSync.native(absolute);
    if (!leadsOut(absolute, real, folders)) return readFileBytes(real, MAX_TOKEN_TEXT);
  } catch {
    return refuseExport(file, 'is not there or cannot be read');
  }
  return refuseExport(file, 'is behind a link out of the project');
}

function exportText(file: string, folders: Folders): string {
  const bytes = exportBytes(file, folders);
  if (bytes === undefined) return refuseExport(file, 'is no file, or is larger than 4 MB');
  try {
    return STRICT_UTF8.decode(bytes);
  } catch {
    return refuseExport(file, 'is not UTF-8 text');
  }
}

function importPlan(file: string, ours: string | undefined, theirs: string): ImportPlan {
  const plan = planImport(ours, theirs);
  if (plan.ok) return plan;
  const name = plan.side === 'ours' ? TOKENS_FILE : quoted(file);
  const at = plan.line === null ? '' : `line ${String(plan.line)}: `;
  const problem = `cannot be imported: ${at}${plan.problem}`;
  return refuseFile(name, problem, 'fix it and run again; nothing was written');
}

function changesOf(plan: ImportPlan): Changes {
  const shown = (lists: readonly (readonly string[])[]): string[] =>
    lists.map((names) => shownPath(names.join('.')));
  return {
    added: shown(plan.added),
    changed: shown(plan.changed),
    kept: shown(plan.kept),
    following: shown(plan.following),
    clashes: shown(plan.clashes),
    unfit: shown(plan.unfit),
  };
}

function sayChanges({ say, paint }: Reporter, changes: Changes): void {
  for (const [key, title] of Object.entries(TITLES)) {
    const names = changes[key as keyof Changes];
    if (names.length === 0) continue;
    say(paint('bold', `${title} (${String(names.length)}):`));
    sayFirst(
      say,
      names.map((name) => `  ${name}`),
    );
  }
  say(paint('bold', 'The token file after the import:'));
}

function dryRun({ context }: Session, report: Reporter, { rootReal, text, plan }: Rewrite): null {
  const { brand } = context;
  const writes = plan?.writes ?? new Map([[TOKENS_FILE, text]]);
  sayDiffs({ asking: { report }, rootReal, brand, flags: { verbose: true } }, writes);
  report.say('Dry run: nothing was written.');
  return null;
}

/** What the import writes, with a line about the table. */
function rewriteOf(session: Session, { say, warn }: Reporter, write: TokensWrite): Rewrite {
  const plan = write.text === write.ours ? undefined : renewedTable(session, write);
  if (plan === 'stale') {
    warn(`You changed the table in ${DESIGN_FILE}: run ${session.context.brand.binName} update`);
    return { ...write, plan: undefined };
  }
  if (plan !== undefined) say(`${DESIGN_FILE} gets the new table.`);
  return { ...write, plan };
}

function written({ context }: Session, { rootReal, ours, text, plan }: Rewrite): ApplyResult {
  if (plan !== undefined) return applyPlan(rootReal, plan, context.brand);
  const expected = new Map([[TOKENS_FILE, ours === undefined ? null : exactHash(ours)]]);
  return applyWrites(rootReal, new Map([[TOKENS_FILE, text]]), expected, context.brand);
}

/** Asks, then writes with a backup; null when there is nothing to change, CANCELLED after a no. */
async function applyImport(
  { session, asking }: Run,
  rewrite: Rewrite,
): Promise<ApplyResult | null | Cancelled> {
  const { report } = asking;
  if (rewrite.text === rewrite.ours) {
    report.say('Nothing to change.');
    return null;
  }
  if (!(await confirmApply(asking, COMMAND))) return CANCELLED;
  const applied = written(session, rewrite);
  for (const warning of applied.warnings) report.warn(warning);
  report.say(`Wrote ${TOKENS_FILE}. Backup: ${applied.backup ?? 'none'}`);
  return applied;
}

/** Imports an export into the project's token file: the plan, the question, then the write with a backup. */
export async function runImport(session: Session, file: string, flags: ImportFlags): Promise<number> {
  const run = startRun(session, COMMAND);
  const { root, rootReal } = run;
  const { report } = run.asking;
  const ours = projectTokens(rootReal);
  const plan = importPlan(file, ours, exportText(file, { root, rootReal, cwd: session.context.cwd }));
  const checked = checkedTokens(plan.text);
  const changes = changesOf(plan);
  sayChanges(report, changes);
  sayFirst(report.say, problemLines(report, checked));
  sayCount(report, checked);
  const rewrite = rewriteOf(session, report, { rootReal, ours, text: plan.text });
  const applied = flags.dryRun === true ? dryRun(session, report, rewrite) : await applyImport(run, rewrite);
  if (applied === CANCELLED) {
    report.say('Cancelled. Nothing was written.');
    return 1;
  }
  const exitCode = hasError(checked) || changes.clashes.length + changes.unfit.length > 0 ? 2 : 0;
  return finished(session, { command: 'tokens import', root, changes, ...checked, applied, exitCode });
}
