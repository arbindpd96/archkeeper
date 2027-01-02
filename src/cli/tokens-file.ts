import { UsageError } from '../core/errors.js';
import { REPORT_VERSION } from '../core/report-version.js';
import { placeOf } from '../core/text.js';
import { readTokens } from '../core/tokens/read.js';
import type { TokensReport } from '../core/tokens/report.js';
import type { Session } from './context.js';
import type { Reporter } from './reporter.js';
import { jsonLine, type Printed } from './output.js';
import { readConfined } from './project-files.js';

/** The one token file of a project (ADR-0022). */
export const TOKENS_FILE = 'docs/design/design.tokens.json';

/** What the check of a token file says. */
export type Checked = Pick<Printed<TokensReport>, 'understood' | 'problems'>;

/** Refuses a file with its problem and what to do about it. */
export function refuseFile(file: string, problem: string, hint: string, ...run: readonly string[]): never {
  throw new UsageError({ file, location: '', problem, hint, run });
}

/** The project's token file, or undefined when there is none; anything but a text file there is refused. */
export function projectTokens(rootReal: string): string | undefined {
  const state = readConfined(rootReal, TOKENS_FILE, 'the design tokens');
  if (state === undefined) return undefined;
  if (state.kind === 'file') return state.content;
  return refuseFile(TOKENS_FILE, 'is a link or no text file', 'put the token file itself there');
}

/** Checks a token file; one that cannot be read is one error. */
export function checkedTokens(text: string): Checked {
  const read = readTokens(text);
  if (read.ok) return { understood: read.tokens.length, problems: read.problems };
  const problem = `cannot be read: ${read.problem}`;
  return { understood: 0, problems: [{ path: '(top level)', line: read.line, severity: 'error', problem }] };
}

/** Whether a check found an error, and not only warnings. */
export function hasError({ problems }: Checked): boolean {
  return problems.some(({ severity }) => severity === 'error');
}

const MAX_LISTED = 50;

/** Prints the first lines of a list, so that a question after it stays on the screen. */
export function sayFirst(say: Reporter['say'], lines: readonly string[]): void {
  for (const line of lines.slice(0, MAX_LISTED)) say(line);
  if (lines.length > MAX_LISTED) say(`  and ${String(lines.length - MAX_LISTED)} more; --json lists all`);
}

/** The lines that name each problem with its file, line and path. */
export function problemLines({ paint }: Reporter, { problems }: Checked): string[] {
  return problems.map(({ line, path, severity, problem }) => {
    const label = paint(severity === 'error' ? 'red' : 'yellow', severity);
    return `${placeOf({ file: TOKENS_FILE, line })}: ${label}: ${path} ${problem}`;
  });
}

/** Prints how many tokens pass. */
export function sayCount({ say }: Reporter, { understood, problems }: Checked): void {
  say(`Tokens understood: ${String(understood)}. Problems: ${String(problems.length)}.`);
}

/** Prints the JSON line when `--json` asks for it, and gives the exit code back. */
export function finished(
  { context, flags }: Session,
  report: Omit<Printed<TokensReport>, 'reportVersion' | 'file'>,
): number {
  const line: Printed<TokensReport> = { reportVersion: REPORT_VERSION, file: TOKENS_FILE, ...report };
  if (flags().json === true) context.output.stdout(jsonLine(line));
  return report.exitCode;
}
