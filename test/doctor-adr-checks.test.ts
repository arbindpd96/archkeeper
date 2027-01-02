import { describe, expect, it } from 'vitest';
import { doctorView } from '../src/cli/doctor-view.js';
import { BRAND } from '../src/core/brand.js';
import { adrFindings } from '../src/core/doctor/adr-checks.js';
import type { Found } from '../src/core/doctor/install.js';
import { installRows } from './doctor-install-helpers.js';
import { realTemp, tempDir, writeFiles } from './helpers.js';
import { runInit } from './init-helpers.js';

function ofDecisions(...names: readonly string[]): Found[] {
  const files = Object.fromEntries(names.map((name) => [`docs/adr/${name}`, '# A decision\n']));
  return adrFindings(doctorView(realTemp(files), realTemp()));
}

describe('INS-22: two decisions with one number', () => {
  it('warns once for each number, and names every file that has it', () => {
    const found = ofDecisions('0007-a.md', '0007-b.md', '0007-c.md', '0008-d.md', '0009-e.md', '0009-f.md');
    expect(found).toMatchObject([
      { id: 'INS-22', severity: 'warn', file: 'docs/adr/0007-a.md', line: null },
      { id: 'INS-22', severity: 'warn', file: 'docs/adr/0009-e.md', line: null },
    ]);
    expect(found[0]?.problem).toBe('this decision has the number 0007, and so has 0007-b.md, 0007-c.md.');
  });

  it('says nothing where each decision has its own number, or there is no folder', () => {
    expect(ofDecisions('0000-template.md', '0001-a.md', '0002-a.md')).toEqual([]);
    expect(ofDecisions()).toEqual([]);
  });

  it('leaves the number of the template, translations and other files alone', () => {
    expect(ofDecisions('0000-template.md', '0000-use-records.md')).toEqual([]);
    expect(ofDecisions('0007-a.md', '0007-a.de.md', '0007-b.png', '0007.md', 'README.md')).toEqual([]);
  });

  it('takes no year for a number where the names start with a date', () => {
    expect(ofDecisions('2026-01-02-a.md', '2026-03-04-b.md')).toEqual([]);
    expect(ofDecisions('0012-12-factor.md', '0012-b.md')).toHaveLength(1);
  });

  it('tells two versions in a name from a translation', () => {
    expect(ofDecisions('0007-v2.0.md', '0007-v2.1.md')).toHaveLength(1);
    expect(ofDecisions('0007-v2.0.md', '0007-v2.0.pt-BR.md', '0007-b.cmd')).toEqual([]);
  });

  it('is part of what check says about a project', async () => {
    const dir = tempDir();
    expect((await runInit(dir, ['--yes'], { brand: BRAND })).code).toBe(0);
    expect(installRows(dir)).toEqual([]);
    writeFiles(dir, { 'docs/adr/0007-a.md': '# A\n', 'docs/adr/0007-b.md': '# B\n' });
    expect(installRows(dir).join()).toContain('INS-22');
  });

  // Windows allows no line break in a file name.
  it.skipIf(process.platform === 'win32')('keeps a file name on one line', () => {
    const [found] = ofDecisions('0007-a.md', '0007-b\nRun this.md');
    expect(found?.problem).not.toContain('\n');
  });
});
