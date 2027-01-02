import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readAccidents } from '../benchmarks/numbers/accidents.mjs';

const folder = path.resolve(import.meta.dirname, '..', 'benchmarks', 'accidents');
const { entries, sha256 } = readAccidents(path.join(folder, 'list.json'));
const marked = entries as readonly { command: string; example?: string; spelling?: string }[];

describe('the public list of accidents', () => {
  it('is the one whose checksum and size its page names', () => {
    const page = readFileSync(path.join(folder, 'README.md'), 'utf8');
    expect(page).toContain(sha256);
    expect(page).toContain(`holds ${String(entries.length)} commands`);
    expect(marked.filter(({ spelling }) => spelling === 'recap')).toHaveLength(8);
  });

  it('says who put the word "example" into a command', () => {
    for (const { command, example } of marked) {
      const allowed = command.includes('example') ? ['reporter', 'us', 'both'] : [undefined];
      expect(allowed, command).toContain(example);
    }
  });

  it('marks nothing else, so that it does not say which commands pass', () => {
    const fields = new Set(entries.flatMap((entry) => Object.keys(entry)));
    expect([...fields].sort()).toEqual(['command', 'date', 'example', 'source', 'spelling']);
  });
});
