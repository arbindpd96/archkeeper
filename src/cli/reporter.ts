import type { Brand } from '../core/brand.js';
import type { ProblemReport } from '../core/errors.js';
import { currentName } from '../core/legacy.js';
import { lockFilePath } from '../core/lock.js';
import { escapeUnprintable } from '../core/text.js';
import { unifiedDiff } from '../core/unified-diff.js';
import type { CliContext } from './context.js';
import { page } from './look/lines.js';
import { type Theme, themeFor } from './look/theme.js';
import { folded, type StyleFormat, styled } from './output.js';
import { textAt } from './project-files.js';

/** What init prints: lines on stdout unless --json is set, warnings on stderr always. */
export interface Reporter {
  readonly say: (text?: string) => void;
  readonly warn: (text: string) => void;
  readonly paint: (format: StyleFormat, text: string) => string;
  /** Breaks a sentence between words where the terminal is full; never for a command or path someone copies. */
  readonly fold: (sentence: string, whole?: number) => string;
  /** How to look in this terminal; plain in a script, so the blocks of `look/` need to ask nothing. */
  readonly theme: Theme;
  /** Prints blocks as one screen, as {@link page} sets them; nothing with --json. */
  readonly show: (...blocks: readonly (readonly string[])[]) => void;
}

/** What a reporter needs to know: whether the last line is JSON, and whether `--yes` answers for a person. */
export interface Scripted {
  readonly json?: boolean | undefined;
  readonly yes?: boolean | undefined;
}

/** A reporter for a command; with `json` set, only warnings and the final JSON reach the terminal. */
export function reporterFor(
  { output, terminal }: Pick<CliContext, 'output' | 'terminal'>,
  { json = false, yes = false }: Scripted = {},
): Reporter {
  return {
    theme: themeFor(terminal, json || yes),
    show: (...blocks) => {
      if (!json) output.stdout(page(...blocks));
    },
    say: (text = '') => {
      if (!json) output.stdout(`${text}\n`);
    },
    warn: (text) => {
      output.stderr(`${styled(output, 'yellow', 'Warning:', 'stderr')} ${escapeUnprintable(text)}\n`);
    },
    paint: (format, text) => styled(output, format, text),
    fold: (sentence, whole) => folded(sentence, output.columns, whole),
  };
}

/** Warns about each problem as `file: location: problem (hint)`, such as a file detection could not read. */
export function warnProblems(report: Reporter, reports: readonly ProblemReport[]): void {
  for (const { file, location, problem, hint } of reports) {
    report.warn(`${file}: ${location === '' ? '' : `${location}: `}${problem} (${hint})`);
  }
}

const DIFF_STYLE: readonly [prefix: string, format: StyleFormat][] = [
  ['@@', 'cyan'],
  ['+', 'green'],
  ['-', 'red'],
];

/**
 * A unified diff of one file for the terminal, escaped and coloured.
 * Only the first two lines count as file lines, so a removed `---` rule reads as a removal.
 */
export function diffLines(diff: string, paint: Reporter['paint']): string[] {
  return diff
    .trimEnd()
    .split('\n')
    .map((line, index) => {
      const format = index < 2 ? 'bold' : DIFF_STYLE.find(([prefix]) => line.startsWith(prefix))?.[1];
      const text = escapeUnprintable(line);
      return format === undefined ? text : paint(format, text);
    });
}

/** What {@link sayDiffs} reads of an init, update or uninstall run. */
interface DiffRun {
  readonly asking: { readonly report: Reporter };
  readonly rootReal: string;
  readonly brand: Brand;
  readonly flags: { readonly verbose?: boolean };
}

// The kit's bundled hooks and lock, under its current or an earlier name; a plan's writes never hold the base blobs.
function isMachineMade(file: string, brand: Brand): boolean {
  const name = currentName(file, brand);
  return name === lockFilePath(brand) || name.startsWith(`${brand.hookDir}/`);
}

function leftOutLines(created: number, kit: number): string[] {
  if (created + kit === 0) return [];
  const files = created === 0 ? [] : [`${String(created)} new ${created === 1 ? 'file' : 'files'}`];
  const own = kit === 0 ? [] : [`${String(kit)} of the kit's own${created === 0 ? ' files' : ''}`];
  const [are, them] = created + kit === 1 ? ['is', 'it'] : ['are', 'them'];
  return ['', `${[...files, ...own].join(' and ')} ${are} not shown. Add --verbose to read ${them}.`];
}

/** What a `--dry-run` prints of the files a plan writes: their diffs, and the line that counts those left out. */
interface ShownDiffs {
  readonly diffs: readonly string[];
  readonly notShown: readonly string[];
}

/**
 * A unified diff of each file `writes` changes, as `--dry-run` shows them.
 * Without `--verbose` it only counts new files, which the plan names, and the kit's machine-made ones.
 */
export function diffsOf(run: DiffRun, writes: ReadonlyMap<string, string | null>): ShownDiffs {
  const { paint } = run.asking.report;
  const diffs: string[] = [];
  const leftOut = { created: 0, kit: 0 };
  for (const [file, text] of writes) {
    const before = textAt(run.rootReal, file);
    const diff = unifiedDiff(file, before, text ?? undefined);
    if (diff === '') continue;
    if (run.flags.verbose !== true && isMachineMade(file, run.brand)) leftOut.kit += 1;
    else if (run.flags.verbose !== true && before === undefined) leftOut.created += 1;
    else for (const line of ['', ...diffLines(diff, paint)]) diffs.push(line);
  }
  return { diffs, notShown: leftOutLines(leftOut.created, leftOut.kit) };
}

/** Prints what {@link diffsOf} gives, the count of the files left out last. */
export function sayDiffs(run: DiffRun, writes: ReadonlyMap<string, string | null>): void {
  const { diffs, notShown } = diffsOf(run, writes);
  for (const line of [...diffs, ...notShown]) run.asking.report.say(line);
}
