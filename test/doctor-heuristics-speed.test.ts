import { describe, expect, it } from 'vitest';
import { doctorView } from '../src/cli/doctor-view.js';
import { type CheckContext, checkContext } from '../src/core/doctor/check-context.js';
import { heuristicDrafts } from '../src/core/doctor/heuristics/heuristics.js';
import type { Piece } from '../src/core/doctor/pieces.js';
import { realTemp } from './helpers.js';
import { processorTime, timeLimit } from './time-limit.js';

const SIZE = 1_000_000;
const LAST = '-->\n\nBe careful.\n';

function fill(part: string): string {
  return part.repeat(Math.ceil(SIZE / part.length));
}

function lines(count: number, make: (index: number) => string): string {
  return Array.from({ length: count }, (_, index) => make(index)).join('\n');
}

/**
 * The checks' context of a project where CLAUDE.md and the file it imports both hold a text.
 * It says that the text was read: the Markdown reader refuses one this long, and no heuristic would look at it.
 */
function contextOf(text: string, kind: Piece['kind']): CheckContext {
  const files = { 'CLAUDE.md': '@a.md\n', 'a.md': 'x\n', 'package.json': '{"scripts":{"test":"x"}}' };
  const context = checkContext(doctorView(realTemp(files), realTemp()));
  const { graph } = context;
  const lfText = `${text}\n${LAST}`;
  const piece: Piece = { kind, text, line: 1, lang: '', place: { from: 0, to: text.length } };
  return {
    ...context,
    pieces: () => [piece],
    graph: {
      ...graph,
      memoryFile: (path) => ({
        ...graph.memoryFile(path),
        text: lfText,
        lfText,
        reading: { kind: 'read', imports: [] },
      }),
    },
  };
}

describe('a text of 1 MB made to slow the heuristics down', () => {
  it.each<[string, Piece['kind'], string]>([
    ['branches', 'code', fill('├── a.ts\n')],
    ['branches ever deeper', 'code', lines(1_400, (at) => `${' '.repeat(at)}├── a`)],
    ['deep branches', 'code', lines(3_500, (at) => `${' '.repeat(at % 290)}├── a`)],
    ['bars', 'code', fill('|')],
    ['bars and dashes', 'code', fill('|--')],
    ['spaces in a branch', 'code', `├── a${fill(' ')}b`],
    ['lines of spaces', 'code', fill(`├── a${' '.repeat(290)}b\n`)],
    ['terms', 'span', fill('until ')],
    ['terms with a date', 'span', fill('until 2024-01-01 was ')],
    ['months', 'span', fill('due by the end of march, ')],
    ['digits', 'span', `until ${fill('1')}`],
    ['prohibitions', 'span', fill('never read ')],
    ['prohibitions on lines of their own', 'span', fill('never read open cat push .en\n')],
    ['words a prohibition may hold', 'span', `never ${fill('read the ')}`],
    ['paragraphs that forbid something', 'span', fill(`never ${'read the '.repeat(17)}\n\n`)],
    ['items ever deeper', 'span', lines(1_400, (at) => `${' '.repeat(at)}- a`)],
    ['lines of one paragraph', 'span', fill('a\n')],
    ['colons', 'span', fill(': ')],
    ['script names', 'span', fill('npm x.sh bin/ ')],
    ['platitudes', 'span', `write ${fill('clean and ')}`],
    ['package managers', 'span', fill('npm run ')],
    ['names after a package manager', 'span', `npm ${fill('a:')}`],
    ['one long word', 'span', fill('a')],
    ['spaces', 'span', `x${fill(' ')}x`],
    ['list markers', 'span', fill('- ')],
    ['brackets', 'span', fill('![')],
    ['comments', 'span', fill('<!-- \n')],
    ['long lines', 'span', lines(20_000, (at) => `${String(at)}${'long '.repeat(9)}`)],
  ])('stays quick on %s, and reads to the end', (_name, kind, text) => {
    const context = contextOf(text, kind);
    const start = processorTime();
    const drafts = heuristicDrafts(context, '2026-12-29');
    const took = processorTime() - start;
    expect(drafts.map(({ id }) => id)).toContain('MEM-37');
    expect(took).toBeLessThan(timeLimit(2_000));
  });
});
