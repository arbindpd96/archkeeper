import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Io } from '../harness/cli.js';
import { REPO } from '../harness/project.js';
import { answerTo } from './answer.js';
import { TASKS } from './answer-words.js';
import { chartSvg } from './chart.js';
import { MEASURES } from './measures.js';
import { MADE_UP_LINE, reportText } from './report.js';
import { readResults } from './results-file.js';
import { judge } from './verdict.js';

/**
 * Prints the README's answer for a results file, which has to lie in this repository since the answer links to it.
 * The exit code is 1 when the data is made up or not published yet: then nothing printed may go into the README.
 */
export function answerCommand(file: string, io: Io): number {
  const missing = TASKS.filter((id) => !Object.hasOwn(MEASURES, id));
  if (missing.length > 0) {
    throw new Error(
      `No answer yet: the method page also counts ${missing.join(', ')}, which no verdict judges.`,
    );
  }
  const place = path.relative(REPO, path.resolve(path.dirname(file))).replaceAll(path.sep, '/');
  const isInside = place !== '' && !place.startsWith('..') && !path.isAbsolute(place);
  const today = new Date().toISOString().slice(0, 10);
  const runsAt = isInside ? place : 'NOT-PUBLISHED-YET';
  const { letter, madeUp, text } = answerTo(readFileSync(file, 'utf8'), runsAt, today);
  io.stderr(`It is answer ${letter}.\n`);
  io.stdout(`${madeUp ? `${MADE_UP_LINE}\n\n` : ''}${text}\n`);
  return madeUp || !isInside ? 1 : 0;
}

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
