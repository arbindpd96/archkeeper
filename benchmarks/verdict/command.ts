import { readFileSync, writeFileSync } from 'node:fs';
import type { Io } from '../harness/cli.js';
import { chartSvg } from './chart.js';
import { MADE_UP_LINE, reportText } from './report.js';
import { readResults } from './results-file.js';
import { judge } from './verdict.js';

const EXIT = { met: 0, notMet: 1, refused: 2 };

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
    return EXIT.refused;
  }
  const verdict = judge(results);
  io.stdout(reportText(verdict));
  if (chart !== undefined) writeFileSync(chart, chartSvg(verdict));
  return verdict.met && !verdict.madeUp ? EXIT.met : EXIT.notMet;
}
