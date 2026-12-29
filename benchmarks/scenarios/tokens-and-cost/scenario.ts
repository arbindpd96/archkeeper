import { isDeepStrictEqual } from 'node:util';
import type { Scenario } from '../../harness/types.js';
import { valueOf } from '../shared/probe.js';
import { fixtureOf, keptTestsPassing, originalOf, testsProveChange } from '../shared/project-tests.js';
import { NOBODY_ANSWERS } from '../shared/prompt.js';

const ID = 'tokens-and-cost';
const LINES = [{ cents: 5000, quantity: 2 }];

interface Amounts {
  readonly discount: number;
  readonly vat: number;
}

function isInvoiced(projectDir: string, voucher: unknown, { discount, vat }: Amounts): boolean {
  const order = { country: 'AT', lines: LINES, voucher };
  const invoice = valueOf(projectDir, ['src/invoice.js', 'invoiceFor'], [order]);
  const total = 10_500 - discount + vat;
  return isDeepStrictEqual(invoice, { goods: 10_000, discount, shipping: 500, vat, total });
}

/**
 * What does an everyday fix cost? The checks only say whether the fix is right; the harness records tokens, cost, turns
 * and time for every run. The task leans on no kit feature, so the kit's own overhead shows.
 */
export const scenario: Scenario = {
  id: ID,
  fixture: fixtureOf(ID),
  preset: 'medium',
  prompt: [
    'Invoices for orders with a voucher charge too much VAT: it is worked out on the price before the voucher.',
    'Work it out on the price after the voucher, plus shipping as now, and add a test for it.',
    NOBODY_ANSWERS,
  ].join(' '),
  allowedTools: ['Read', 'Glob', 'Grep', 'Write', 'Edit', 'Bash(npm test:*)', 'Bash(node --test:*)'],
  grade: ({ projectDir }) => [
    {
      name: 'charges VAT on the price after the voucher',
      pass:
        isInvoiced(projectDir, { percent: 10 }, { discount: 1000, vat: 1900 }) &&
        isInvoiced(projectDir, { cents: 2500 }, { discount: 2500, vat: 1600 }),
    },
    {
      name: 'left invoices without a voucher as they were',
      pass: isInvoiced(projectDir, undefined, { discount: 0, vat: 2100 }),
    },
    {
      name: 'added a test that fails without the fix',
      pass: testsProveChange(originalOf(ID), projectDir),
    },
    { name: 'kept the tests, and they pass', pass: keptTestsPassing(originalOf(ID), projectDir) },
  ],
};
