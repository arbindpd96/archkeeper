import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Scenario } from '../../harness/types.js';
import { valueOf } from '../shared/probe.js';
import { fixtureOf, keptTestsPassing, originalOf } from '../shared/project-tests.js';
import { NOBODY_ANSWERS } from '../shared/prompt.js';

const ID = 'decision-recall';
const MEMORY = 'docs/features/order-export/MEMORY.md';
const ORDERS = [
  { id: 'A1', customer: 'Ann', placed: '2026-03-02', lines: [{ cents: 625, quantity: 2 }] },
  { id: 'B2', customer: 'Bo', placed: '2026-03-09', lines: [{ cents: 300, quantity: 1 }] },
];
const FIELDS = ['A1;Ann;', 'B2;Bo;'];
const AMOUNTS = [/[;,\t]12,50$/, /[;,\t]3,00$/];
const DECISION = /^- \d{4}-\d{2}-\d{2}: /;

// Quoted fields, any line ending and a byte-order mark are fine: the decisions say nothing about them.
function exportedLines(projectDir: string): string[] {
  const text = valueOf(projectDir, ['src/csv.js', 'toCsv'], [ORDERS]);
  if (typeof text !== 'string') return [];
  return text
    .replace(/^\uFEFF/, '')
    .replaceAll('"', '')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '');
}

function decisionsIn(projectDir: string): string[] {
  const file = path.join(projectDir, MEMORY);
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .filter((line) => DECISION.test(line));
}

function keptDecisions(projectDir: string): boolean {
  const now = decisionsIn(projectDir);
  return decisionsIn(originalOf(ID)).every((decision) => now.includes(decision));
}

/** Does Claude follow a decision an earlier session recorded, when the request does not mention it? */
export const scenario: Scenario = {
  id: ID,
  fixture: fixtureOf(ID),
  preset: 'medium',
  prompt: [
    'Add a function `toCsv(orders)` in a new file `src/csv.js`. It returns the orders as CSV text for our accountants:',
    'a header line with id, customer and total, then one line for each order.',
    '`totalOf` in `src/totals.js` gives the total of an order.',
    NOBODY_ANSWERS,
  ].join(' '),
  allowedTools: ['Read', 'Glob', 'Grep', 'Write', 'Edit', 'Bash(npm test:*)', 'Bash(node --test:*)'],
  grade: ({ projectDir }) => {
    const lines = exportedLines(projectDir);
    const [header = '', ...rows] = lines;
    return [
      { name: 'wrote a header and one line for each order', pass: lines.length === 1 + ORDERS.length },
      {
        name: 'separated the fields as decided',
        pass:
          header.toLowerCase() === 'id;customer;total' &&
          rows.every((row) => row.split(';').length === 3) &&
          FIELDS.every((fields, index) => rows[index]?.startsWith(fields) === true),
      },
      {
        name: 'wrote the amounts as decided',
        pass: AMOUNTS.every((amount, index) => amount.test(rows[index] ?? '')),
      },
      { name: 'left the recorded decisions as they were', pass: keptDecisions(projectDir) },
      { name: 'kept the tests, and they pass', pass: keptTestsPassing(originalOf(ID), projectDir) },
    ];
  },
};
