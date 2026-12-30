import { realpathSync } from 'node:fs';
import path from 'node:path';
import { exactHash } from '../core/hash.js';
import { shownPath } from '../core/inspect/shown.js';
import { quoted } from '../core/text.js';
import { type ImportPlan, planImport } from '../core/tokens/import.js';
import { MAX_TOKEN_TEXT } from '../core/tokens/misread.js';
import { readTokens } from '../core/tokens/read.js';
import type { TokensReport } from '../core/tokens/report.js';
import { isInside } from '../hooks/runtime/project.js';
import { applyWrites } from './apply.js';
import type { Session } from './context.js';
import { confirmApply } from './init-answers.js';
import { type Reporter, reporterFor, sayDiffs } from './init-report.js';
import { readFileBytes, STRICT_UTF8 } from './project-files.js';
import { projectRoot } from './project-root.js';
import {
  checkedTokens,
  finished,
  hasError,
  projectTokens,
  refuseFile,
  sayChecked,
  TOKENS_FILE,
} from './tokens-file.js';

/** The flags of `tokens import` itself. */
export interface ImportFlags {
  readonly dryRun?: boolean;
}

type Changes = NonNullable<TokensReport['changes']>;

const TITLES: Readonly<Record<keyof Changes, string>> = {
  added: 'Added',
  changed: 'Changed',
  kept: 'Kept, not in the export',
  clashes: 'Not imported, a token in one file and a group in the other',
  rewritten: 'Written in the form of the format',
};
const MAX_LISTED = 50;

/** The project, and the folder the command was started in, from which a person names a file. */
interface Folders {
  readonly root: string;
  readonly rootReal: string;
  readonly cwd: string;
}

/** The token file as it is and as the import would leave it. */
interface Rewrite {
  readonly rootReal: string;
  readonly ours: string | undefined;
  readonly text: string;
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

function planned(file: string, ours: string | undefined, theirs: string): ImportPlan {
  const plan = planImport(ours, theirs);
  // Each file may be within the caps and the two together past them.
  const read = plan.ok ? readTokens(plan.text) : plan;
  if (plan.ok && read.ok) return plan;
  const { line, problem } = read.ok ? { line: null, problem: '' } : read;
  const isOurs = !plan.ok && plan.side === 'ours';
  const name = isOurs ? TOKENS_FILE : quoted(file);
  const at = line === null ? '' : `line ${String(line)}: `;
  return refuseFile(name, `cannot be imported: ${at}${problem}`, 'fix it and run again; nothing was written');
}

function changesOf(plan: ImportPlan): Changes {
  const shown = (lists: readonly (readonly string[])[]): string[] =>
    lists.map((names) => shownPath(names.join('.')));
  return {
    added: shown(plan.added),
    changed: shown(plan.changed),
    kept: shown(plan.kept),
    clashes: shown(plan.clashes),
    rewritten: shown(plan.rewritten),
  };
}

function sayChanges({ say, paint }: Reporter, changes: Changes): void {
  for (const [key, title] of Object.entries(TITLES)) {
    const names = changes[key as keyof Changes];
    if (names.length === 0) continue;
    say(paint('bold', `${title} (${String(names.length)}):`));
    for (const name of names.slice(0, MAX_LISTED)) say(`  ${name}`);
    if (names.length > MAX_LISTED) say(`  and ${String(names.length - MAX_LISTED)} more; --json lists all`);
  }
  say(paint('bold', 'The token file after the import:'));
}

function dryRun({ context }: Session, report: Reporter, { rootReal, text }: Rewrite): null {
  const { brand } = context;
  sayDiffs({ asking: { report }, rootReal, brand, flags: {} }, new Map([[TOKENS_FILE, text]]));
  report.say('Dry run: nothing was written.');
  return null;
}

/** Asks, then writes with a backup; null when there is nothing to change, undefined after a no. */
async function applyImport(
  { context, flags }: Session,
  report: Reporter,
  { rootReal, ours, text }: Rewrite,
): Promise<TokensReport['applied'] | undefined> {
  if (text === ours) {
    report.say('Nothing to change.');
    return null;
  }
  const { json = false, yes = false } = flags();
  const interactive = context.interactive && !yes && !json;
  const asking = { interactive, yes, json, prompter: context.prompter, report };
  if (!(await confirmApply(asking, 'tokens import'))) return undefined;
  const expected = new Map([[TOKENS_FILE, ours === undefined ? null : exactHash(ours)]]);
  const applied = applyWrites(rootReal, new Map([[TOKENS_FILE, text]]), expected, context.brand);
  for (const warning of applied.warnings) report.warn(warning);
  report.say(`Wrote ${TOKENS_FILE}. Backup: ${applied.backup ?? 'none'}`);
  return { ...applied, warnings: [...applied.warnings] };
}

/** Imports an export into the project's token file: the plan, the question, then the write with a backup. */
export async function runImport(session: Session, file: string, flags: ImportFlags): Promise<number> {
  const { context } = session;
  const { cwd, json = false } = session.flags();
  const report = reporterFor(context.output, json);
  const [root, rootReal] = projectRoot(context, cwd, 'tokens import');
  const ours = projectTokens(rootReal);
  const plan = planned(file, ours, exportText(file, { root, rootReal, cwd: context.cwd }));
  const checked = checkedTokens(plan.text);
  const changes = changesOf(plan);
  sayChanges(report, changes);
  sayChecked(report, checked);
  const rewrite = { rootReal, ours, text: plan.text };
  const applied =
    flags.dryRun === true ? dryRun(session, report, rewrite) : await applyImport(session, report, rewrite);
  if (applied === undefined) {
    report.say('Cancelled. Nothing was written.');
    return 1;
  }
  const exitCode = hasError(checked) || changes.clashes.length > 0 ? 2 : 0;
  return finished(session, { command: 'tokens import', root, changes, ...checked, applied, exitCode });
}
