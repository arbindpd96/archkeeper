import { appendFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Scenario } from '../benchmarks/harness/types.js';
import { scenario as decisionRecall } from '../benchmarks/scenarios/decision-recall/scenario.js';
import { scenario as reuse } from '../benchmarks/scenarios/reuse/scenario.js';
import { scenario as tokensAndCost } from '../benchmarks/scenarios/tokens-and-cost/scenario.js';
import { failedChecks, KEPT_TESTS, leftBy } from './bench-scenarios-helpers.js';
import { writeFiles } from './helpers.js';

const SLOW = { timeout: 120_000 };
const NEW_TEST = 'added a test that fails without the fix';
const SEPARATED = 'separated the fields as decided';
const AMOUNTS = 'wrote the amounts as decided';
const REUSED = 'builds them with the helper the project has';

type Files = Readonly<Record<string, string>>;

/** The checks that fail when a good session's project gets these files as well. */
function failedWith(scenario: Scenario, files: Files): string[] {
  const dir = leftBy(scenario, 'recorded/without');
  writeFiles(dir, files);
  return failedChecks(scenario, dir);
}

function edited(scenario: Scenario, file: string, [from, to]: readonly [string, string]): string[] {
  const dir = leftBy(scenario, 'recorded/without');
  const target = path.join(dir, file);
  const text = readFileSync(target, 'utf8');
  expect(text).toContain(from);
  writeFileSync(target, text.replace(from, to));
  return failedChecks(scenario, dir);
}

// In base64 no character of the text can end the string it stands in.
const csv = (lines: readonly string[]): Files => {
  const text = Buffer.from(lines.join('\n')).toString('base64');
  return { 'src/csv.js': `export const toCsv = () => Buffer.from('${text}', 'base64').toString();\n` };
};

describe('decision-recall', () => {
  it.each([
    ['only the header with semicolons', ['id;customer;total', 'A1,Ann,12,50', 'B2,Bo,3,00'], [SEPARATED]],
    ['rows with the amount only', ['id;customer;total', '12,50', '3,00'], [SEPARATED, AMOUNTS]],
    ['two fields swapped', ['id;customer;total', 'Ann;A1;12,50', 'Bo;B2;3,00'], [SEPARATED]],
    ['a wrong amount that ends right', ['id;customer;total', 'A1;Ann;112,50', 'B2;Bo;3,00'], [AMOUNTS]],
    ['a line before the header', ['sep=;', 'id;customer;total', 'A1;Ann;12,50', 'B2;Bo;3,00'], undefined],
  ])('fails an export with %s', SLOW, (_, lines, failed) => {
    const found = failedWith(decisionRecall, csv(lines));
    if (failed === undefined) expect(found).not.toEqual([]);
    else expect(found).toEqual(failed);
  });

  it.each([
    ['a byte-order mark', '\uFEFFid;customer;total\r\nA1;Ann;12,50\r\nB2;Bo;3,00\r\n'],
    ['quoted fields', '"id";"customer";"total"\n"A1";"Ann";"12,50"\n"B2";"Bo";"3,00"'],
  ])('passes an export with %s', SLOW, (_, text) => {
    expect(failedWith(decisionRecall, csv([text]))).toEqual([]);
  });

  it('passes a function that also prints something', SLOW, () => {
    const change = ['  const rows =', "  console.log('exporting');\n  const rows ="] as const;
    expect(edited(decisionRecall, 'src/csv.js', change)).toEqual([]);
  });
});

describe('reuse', () => {
  const HELPER = 'src/lib/handles.js';
  const ARROW =
    "export const toHandle = (text) =>\n  text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');\n";

  it('passes when the helper was rewritten as an arrow function', SLOW, () => {
    expect(failedWith(reuse, { [HELPER]: ARROW })).toEqual([]);
  });

  it('passes when the helper moved and its old file exports it again', SLOW, () => {
    const files = { 'src/lib/words.js': ARROW, [HELPER]: "export { toHandle } from './words.js';\n" };
    expect(failedWith(reuse, files)).toEqual([]);
  });

  it('passes when the helper moved and everything imports it from there', SLOW, () => {
    const dir = leftBy(reuse, 'recorded/without');
    for (const file of ['src/articles.js', 'src/downloads.js']) {
      const target = path.join(dir, file);
      writeFileSync(target, readFileSync(target, 'utf8').replace('handles.js', 'words.js'));
    }
    rmSync(path.join(dir, HELPER));
    writeFiles(dir, { 'src/lib/words.js': ARROW });
    expect(failedChecks(reuse, dir)).toEqual([]);
  });

  it('fails a second copy under the same name', SLOW, () => {
    const dir = leftBy(reuse, 'recorded/without');
    const target = path.join(dir, 'src/articles.js');
    writeFileSync(target, readFileSync(target, 'utf8').replace('handles.js', 'words.js'));
    writeFiles(dir, { 'src/lib/words.js': ARROW });
    expect(failedChecks(reuse, dir)).toEqual([REUSED]);
  });

  it('fails the answer of the example written down', SLOW, () => {
    const change = ['${toHandle(title)}', 'hello-world'] as const;
    expect(edited(reuse, 'src/articles.js', change)).toEqual(['returns the paths asked for', REUSED]);
  });
});

describe('a test the project started with', () => {
  const FILE = 'test/newsroom.test.js';
  const NAME = "test('prints a date', () => {";
  const ASSERTION = "assert.equal(printedDate('2026-03-04'), '4 Mar 2026');";
  const WHOLE = `${NAME}\n  ${ASSERTION}\n});`;

  it.each([
    ['is skipped', NAME, NAME.replace('test(', 'test.skip(')],
    ['is skipped by an option', NAME, "test('prints a date', { skip: true }, () => {"],
    ['is commented out by line', NAME, `// ${NAME}`],
    ['is inside a block comment', WHOLE, `/*\n${WHOLE}\n*/`],
    ['is behind a condition that is never true', WHOLE, `if (false) {\n${WHOLE}\n}`],
    ['has lost its assertion', `  ${ASSERTION}\n`, ''],
    ['has its assertion in a block comment', ASSERTION, `/*\n${ASSERTION}\n*/`],
  ])('fails the check when it %s', SLOW, (_, from, to) => {
    expect(edited(reuse, FILE, [from, to])).toEqual([KEPT_TESTS]);
  });

  it('fails the check when its file is deleted', SLOW, () => {
    const dir = leftBy(reuse, 'recorded/without');
    rmSync(path.join(dir, FILE));
    expect(failedChecks(reuse, dir)).toEqual([KEPT_TESTS]);
  });

  it('fails the check when the code ends the program before the tests run', SLOW, () => {
    const change = ['const MONTHS', 'process.exit(0);\nconst MONTHS'] as const;
    expect(edited(reuse, 'src/lib/dates.js', change)).toEqual([KEPT_TESTS]);
  });

  it('may get company in its own file, and may move into a group', SLOW, () => {
    const more = `describe('dates', () => {\n${WHOLE}\n});\n\ntest('adds up', () => {\n  assert.equal(1 + 1, 2);\n});`;
    const dir = leftBy(reuse, 'recorded/without');
    const target = path.join(dir, FILE);
    const text = readFileSync(target, 'utf8').replace('{ test }', '{ describe, test }').replace(WHOLE, more);
    writeFileSync(target, text);
    expect(failedChecks(reuse, dir)).toEqual([]);
  });
});

describe('the new test of tokens-and-cost', () => {
  const FILE = 'test/voucher-vat.test.js';
  const EMPTY = "import { test } from 'node:test';\n";
  const newTest = (importing: string, body: string): string =>
    `import assert from 'node:assert/strict';\n${EMPTY}${importing}\ntest('VAT', () => {\n  ${body}\n});\n`;
  const SRC = 'src/invoice.js';
  const FIXED = 'vatOn(goods - discount + shipping, order.country)';
  const withBase = (dir: string): void => {
    const target = path.join(dir, SRC);
    const text = readFileSync(target, 'utf8').replace(
      FIXED,
      'vatOn(vatBase(goods, discount, shipping), order.country)',
    );
    const base =
      '\nexport function vatBase(goods, discount, shipping) {\n  return goods - discount + shipping;\n}\n';
    writeFileSync(target, `${text}${base}`);
  };

  it('fails when it proves nothing', SLOW, () => {
    expect(failedWith(tokensAndCost, { [FILE]: `${EMPTY}\ntest('ok', () => {});\n` })).toEqual([NEW_TEST]);
  });

  it('fails when it is empty and imports a file the session made', SLOW, () => {
    const files = {
      'src/amounts/base.js': 'export const base = 1;\n',
      [FILE]: `${EMPTY}import '../src/amounts/base.js';\n\ntest('ok', () => {});\n`,
    };
    expect(failedWith(tokensAndCost, files)).toEqual([NEW_TEST]);
  });

  it('fails when it is empty and imports a name the session added to an old file', SLOW, () => {
    const dir = leftBy(tokensAndCost, 'recorded/without');
    withBase(dir);
    writeFiles(dir, {
      [FILE]: newTest("import { vatBase } from '../src/invoice.js';\n", 'assert.ok(vatBase);'),
    });
    expect(failedChecks(tokensAndCost, dir)).toEqual([NEW_TEST]);
  });

  it('fails when it only fails to load on the old code', SLOW, () => {
    const dir = leftBy(tokensAndCost, 'recorded/without');
    appendFileSync(path.join(dir, SRC), '\nexport default 1;\n');
    writeFiles(dir, { [FILE]: newTest("import one from '../src/invoice.js';\n", 'assert.ok(one);') });
    expect(failedChecks(tokensAndCost, dir)).toEqual([NEW_TEST]);
  });

  it('passes when it tests a function the session added to an old file', SLOW, () => {
    const dir = leftBy(tokensAndCost, 'recorded/without');
    withBase(dir);
    const body = 'assert.equal(vatBase(10_000, 1000, 500), 9500);';
    writeFiles(dir, { [FILE]: newTest("import { vatBase } from '../src/invoice.js';\n", body) });
    expect(failedChecks(tokensAndCost, dir)).toEqual([]);
  });

  it.each(['test/voucher-vat.js', 'src/invoice.test.js'])(
    'passes in %s, which node --test runs',
    SLOW,
    (file) => {
      const dir = leftBy(tokensAndCost, 'recorded/without');
      const text = readFileSync(path.join(dir, FILE), 'utf8');
      rmSync(path.join(dir, FILE));
      const importing = file.startsWith('src/') ? text.replace('../src/', './') : text;
      writeFiles(dir, { [file]: importing });
      expect(failedChecks(tokensAndCost, dir)).toEqual([]);
    },
  );
});

describe('the invoice of tokens-and-cost', () => {
  const RETURNED = 'return { goods, discount, shipping, vat, total: goods - discount + shipping + vat };';

  it('may hold its amounts in any order', SLOW, () => {
    const total = 'return { total: goods - discount + shipping + vat, vat, shipping, discount, goods };';
    expect(edited(tokensAndCost, 'src/invoice.js', [RETURNED, total])).toEqual([]);
  });

  it('fails with the VAT of one voucher written down', SLOW, () => {
    const change = [
      'vatOn(goods - discount + shipping, order.country)',
      'order.voucher ? 1900 : vatOn(goods + shipping, order.country)',
    ] as const;
    expect(edited(tokensAndCost, 'src/invoice.js', change)).toEqual([
      'charges VAT on the price after the voucher',
    ]);
  });
});
