import { readdirSync } from 'node:fs';
import path from 'node:path';
import {
  javaScriptOnly,
  type Linter,
  LINTERS,
  type LintSetup,
  packageManifest,
  packageNames,
} from '../core/lint-configs.js';
import { PACKAGE_JSON } from '../core/detect-node.js';
import type { Lock } from '../core/lock.js';
import type { RenderTree } from '../core/render.js';
import type { ProjectView, StackProfile } from '../core/stack-profile.js';
import { escapeUnprintable } from '../core/text.js';
import { unifiedDiff } from '../core/unified-diff.js';
import { diffLines, type Reporter } from './init-report.js';
import { type InitRun, type Planned, textAt } from './init-run.js';
import { lstatOrUndefined, readFileBytes } from './project-files.js';

const MOST_BYTES = 1_048_576;
const MOST_FOLDERS = 2000;
const UNSEARCHED = new Set(['node_modules', 'venv', 'vendor', 'site-packages']);

/** A linter config the kit does not write, since `file` shows that the project has linting set up, or may have. */
export interface LintLeft {
  readonly linter: Linter;
  readonly file: string;
  readonly setup: LintSetup;
  readonly content: string;
}

/** The tree without the linter configs the kit leaves out, and why it leaves each out. */
export interface SettledLint {
  readonly tree: RenderTree;
  readonly left: readonly LintLeft[];
}

type Found = Pick<LintLeft, 'file' | 'setup'>;

// A name that cannot be looked up counts as there: the kit creates a config only where it is sure that none is.
function isThere(absolute: string): boolean {
  try {
    return lstatOrUndefined(absolute) !== undefined;
  } catch {
    return true;
  }
}

// Undefined for a link, a folder, a very large file and one without read permission. The lstat is for Windows, which
// has no flag to open a file without following a link.
function textOf(absolute: string): string | undefined {
  try {
    if (lstatOrUndefined(absolute)?.isFile() !== true) return undefined;
    return readFileBytes(absolute, MOST_BYTES)?.toString('utf8');
  } catch {
    return undefined;
  }
}

function setupIn(folder: string, linter: Linter, names: ReadonlySet<string>): Found | undefined {
  const has = (name: string): boolean => names.has(name);
  const config = linter.configs.find(has);
  if (config !== undefined) return { file: config, setup: 'own' };
  const more = [...names].filter((name) => linter.sharedNames?.test(path.join(path.basename(folder), name)));
  for (const file of [...linter.shared.filter(has), ...more]) {
    const text = textOf(path.join(folder, file));
    const setup = text === undefined ? 'unread' : linter.setupIn(file, text);
    if (setup !== undefined) return { file, setup };
  }
  const other = linter.otherConfigs.find(has);
  return other === undefined ? undefined : { file: other, setup: 'other' };
}

// ESLint and Ruff look for a config from a file's folder up to the root of the file system.
function foldersUp(rootReal: string): string[] {
  const parent = path.dirname(rootReal);
  return parent === rootReal ? [rootReal] : [rootReal, ...foldersUp(parent)];
}

// A folder that cannot be listed, such as a database's, holds no config a linter could read either.
function entriesOf(folder: string): { readonly names: Set<string>; readonly below: string[] } {
  try {
    const entries = readdirSync(folder, { withFileTypes: true });
    const below = entries.filter(
      (entry) => entry.isDirectory() && !entry.name.startsWith('.') && !UNSEARCHED.has(entry.name),
    );
    return {
      names: new Set(entries.map((entry) => entry.name)),
      below: below.map((entry) => path.join(folder, entry.name)),
    };
  } catch {
    return { names: new Set(), below: [] };
  }
}

/**
 * Adds folders to the ones to search, no more than it takes to pass the limit: a call with 130,000 arguments, one for
 * each folder of a data set, overflows the stack.
 */
export function enqueue(queue: string[], below: readonly string[]): void {
  queue.push(...below.slice(0, MOST_FOLDERS + 1));
}

// A config at the root can change how a package below it is linted: ESLint 8 then ignores the package's .eslintrc.
function setupBelow(rootReal: string, linter: Linter): Found | undefined {
  const queue = entriesOf(rootReal).below;
  for (let read = 0; read < queue.length; read += 1) {
    const folder = queue[read] ?? '';
    if (read === MOST_FOLDERS) return { file: folder, setup: 'unread' };
    const { names, below } = entriesOf(folder);
    const found = setupIn(folder, linter, names);
    if (found !== undefined) return { ...found, file: path.join(folder, found.file) };
    enqueue(queue, below);
  }
  return undefined;
}

function existingSetup(rootReal: string, linter: Linter): Found | undefined {
  const known = [...linter.configs, ...linter.shared, ...linter.otherConfigs];
  for (const folder of foldersUp(rootReal)) {
    const there = known.filter((name) => isThere(path.join(folder, name)));
    const listed = folder === rootReal ? entriesOf(folder).names : [];
    const found = setupIn(folder, linter, new Set([...there, ...listed]));
    if (found !== undefined) return { ...found, file: path.join(folder, found.file) };
  }
  return setupBelow(rootReal, linter);
}

// With --stack ts and the code in subfolders, the root shows no language, and the project may well hold TypeScript.
function lacksTypeScript({ languages }: StackProfile): boolean {
  return languages.includes('javascript') && !languages.includes('typescript');
}

function isRecorded(lock: Lock | undefined, target: string): boolean {
  return lock?.files.has(target) === true || lock?.removed.some((gone) => gone.path === target) === true;
}

/**
 * Takes each linter config out of the rendered tree where the project has linting set up in any form: at its root,
 * in a folder above or below it, in a shared file, or for another linter. One the lock records, as written or as
 * removed, stays in, so the planner treats it as any create-only file, and so does one that is the kit's already.
 */
export function settleLint(
  rootReal: string,
  profile: StackProfile,
  lock: Lock | undefined,
  rendered: RenderTree,
): SettledLint {
  const tree = new Map(rendered);
  const left: LintLeft[] = [];
  for (const linter of LINTERS) {
    const { target } = linter;
    const [entry] = rendered.get(target) ?? [];
    if (entry === undefined) continue;
    const content = lacksTypeScript(profile) ? javaScriptOnly(entry.content) : entry.content;
    tree.set(target, [{ ...entry, content }]);
    if (isRecorded(lock, target)) continue;
    const found = existingSetup(rootReal, linter);
    if (found === undefined) continue;
    const file = path.relative(rootReal, found.file).split(path.sep).join('/');
    if (file === target && textAt(rootReal, target) === content) continue;
    tree.delete(target);
    left.push({ linter, file, setup: found.setup, content });
  }
  return { tree, left };
}

/**
 * The project as detection reads it, without the linter configs the kit wrote: one is no sign that the linter is
 * installed, and counting it would have the next update add the linter's commands and hook.
 */
export function withoutKitLint(view: ProjectView, lock: Lock | undefined): ProjectView {
  const written = LINTERS.map(({ target }) => target).filter((target) => lock?.files.has(target) === true);
  if (written.length === 0) return view;
  const list = (folder: string): readonly string[] =>
    view.list(folder).filter((name) => folder !== '' || !written.includes(name));
  return { ...view, list };
}

function leftLines({ linter, file, setup, content }: LintLeft, paint: Reporter['paint']): string[] {
  const { name, target } = linter;
  if (setup === 'other') return [`${file} sets up another linter, so the kit adds no ${target}.`];
  if (setup === 'unread') {
    return [`${file} was not read and may set up ${name}, so the kit adds no ${target}.`];
  }
  return [
    `${file} sets up ${name}, so the kit leaves it as it is.`,
    `To take these settings over, ${linter.takeOver(file)}:`,
    ...diffLines(unifiedDiff(target, undefined, content), paint),
  ];
}

/** What `--verbose` and `--dry-run` print for the linter configs left out: why, and the kit's settings as a diff. */
export function lintLines(run: InitRun, left: readonly LintLeft[]): string[] {
  const { paint } = run.asking.report;
  return left.flatMap((one) => ['', ...leftLines({ ...one, file: escapeUnprintable(one.file) }, paint)]);
}

/** The short plan's `--verbose` hint, which also says that a linter setup was found and stays as it is. */
export function lintHint(hint: readonly string[], left: readonly LintLeft[]): readonly string[] {
  if (left.length === 0) return hint;
  const own = left.filter(({ setup }) => setup === 'own');
  const name = left.length === 1 && own.length === 1 ? left[0]?.linter.name : 'linter';
  const see = own.length > 0 ? "the kit's settings" : 'why';
  return [
    `  Your ${name ?? 'linter'} setup stays as it is. Add --verbose to list every file and see ${see}.`,
  ];
}

function neededBy(linter: Linter, planned: Planned, rootReal: string): string[] {
  if (linter.name === 'Ruff') return planned.profile.tools.linters.includes('ruff') ? [] : ['ruff'];
  const manifest = packageManifest(textAt(rootReal, PACKAGE_JSON) ?? '') ?? {};
  const installed = packageNames(manifest);
  const typed = lacksTypeScript(planned.profile) ? [] : ['typescript', 'typescript-eslint'];
  return ['eslint', '@eslint/js', ...typed].filter((name) => !installed.includes(name));
}

/** A Next step for each linter config this run creates whose packages the project lacks; the kit installs none. */
export function lintSteps(rootReal: string, planned: Planned): string[] {
  return LINTERS.filter(({ target }) => typeof planned.plan.writes.get(target) === 'string').flatMap(
    (linter) => {
      const needed = neededBy(linter, planned, rootReal);
      if (needed.length === 0) return [];
      return [`To use ${linter.target}, add to your dev dependencies: ${needed.join(', ')}.`];
    },
  );
}
