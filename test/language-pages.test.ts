import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LANGUAGE_NAMES } from '../src/core/stack-profile.js';
import { REPO_ROOT } from './helpers.js';

const NAMES = Object.values(LANGUAGE_NAMES);
const FROM_TEN = 'ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty';
const CODE = 'LANGUAGE_NAMES in src/core/stack-profile.ts';

const read = (file: string): string => readFileSync(path.join(REPO_ROOT, file), 'utf8');

describe('the languages whose commands AGENTS.md names', () => {
  it.each(['README.md', 'docs/problems.md'])('are counted in %s', (file) => {
    const counted = [...read(file).matchAll(/(\w+) programming languages/g)].map(([, count]) => count);
    expect(counted, `${file} counts the names of ${CODE}`).toEqual([FROM_TEN.split(' ')[NAMES.length - 10]]);
  });

  it('are listed in docs/features.md, in the same order', () => {
    const list = `${NAMES.slice(0, -1).join(', ')} and ${NAMES.at(-1) ?? ''}`;
    const [, listed] = /type check, for (.+?), and from a `Makefile`/.exec(read('docs/features.md')) ?? [];
    expect(listed, `docs/features.md lists the names of ${CODE}`).toBe(list);
  });
});
