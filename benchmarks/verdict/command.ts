import { readFileSync, writeFileSync } from 'node:fs';
import type { Io } from '../harness/cli.js';
import { chartSvg } from './chart.js';
import { MADE_UP_LINE, reportText } from './report.js';
import { readResults } from './results-file.js';
import { judge } from './verdict.js';

/** How `verdict` ends. `none` also stands for a file it cannot read or a chart it cannot write. */
export const VERDICT_EXIT = { met: 0, notMet: 1, none: 2 };

/** Prints the verdict on a results file and draws its chart. The exit code is 0 only when real runs meet the gate. */
export function verdictCommand(file: string, chart: string | undefined, io: Io): number {
  if (chart?.endsWith('.svg') === false) {
    throw new Error(`--chart needs a file that ends in .svg, not ${chart}.`);
  }
  const results = readResults(readFileSync(file, 'utf8'));
  if (results.problems.length > 0) {
    const first = results.madeUp ? `${MADE_UP_LINE}\n` : '';
    const reasons = results.problems.map((problem) => `- ${problem}\n`).join('');
    io.stderr(`${first}No verdict on ${file}:\n${reasons}`);
    return VERDICT_EXIT.none;
  }
  const verdict = judge(results);
  if (chart !== undefined) writeFileSync(chart, chartSvg(verdict));
  io.stdout(reportText(verdict));
  return verdict.met && !verdict.madeUp ? VERDICT_EXIT.met : VERDICT_EXIT.notMet;
}
