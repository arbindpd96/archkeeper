import { UsageError } from '../core/errors.js';
import { REPORT_VERSION } from '../core/report-version.js';
import { readTokens } from '../core/tokens/read.js';
import type { TokensReport } from '../core/tokens/report.js';
import type { Session } from './context.js';
import type { Reporter } from './init-report.js';
import { jsonLine } from './output.js';
import { readConfined } from './project-files.js';

/** The one token file of a project (ADR-0022). */
export const TOKENS_FILE = 'docs/design/design.tokens.json';

/** What the check of a token file says. */
export type Checked = Pick<TokensReport, 'understood' | 'problems'>;

/** Refuses a file with its problem and what to do about it. */
export function refuseFile(file: string, problem: string, hint: string): never {
  throw new UsageError({ file, location: '', problem, hint });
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
  if (read.ok) return { understood: read.tokens.length, problems: [...read.problems] };
  const problem = `cannot be read: ${read.problem}`;
  return { understood: 0, problems: [{ path: '(top level)', line: read.line, severity: 'error', problem }] };
}

/** Whether a check found an error, and not only warnings. */
export function hasError({ problems }: Checked): boolean {
  return problems.some(({ severity }) => severity === 'error');
}

/** Prints each problem with its file, line and path, and how many tokens pass. */
export function sayChecked({ say, paint }: Reporter, { understood, problems }: Checked): void {
  for (const { line, path, severity, problem } of problems) {
    const label = paint(severity === 'error' ? 'red' : 'yellow', severity);
    say(`${TOKENS_FILE}${line === null ? '' : `:${String(line)}`}: ${label}: ${path} ${problem}`);
  }
  say(`Tokens understood: ${String(understood)}. Problems: ${String(problems.length)}.`);
}

/** Prints the JSON line when `--json` asks for it, and gives the exit code back. */
export function finished(
  { context, flags }: Session,
  report: Omit<TokensReport, 'reportVersion' | 'file'>,
): number {
  const line: TokensReport = { reportVersion: REPORT_VERSION, file: TOKENS_FILE, ...report };
  if (flags().json === true) context.output.stdout(jsonLine(line));
  return report.exitCode;
}
