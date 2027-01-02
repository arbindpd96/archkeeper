import { unlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { writeFiles } from './helpers.js';
import { installAt, installed, installRows, onlyFinding, rowOf, SETTINGS } from './doctor-install-helpers.js';
import { findingsAt } from './doctor-projects.js';
import { runUpdate } from './init-helpers.js';
import { edit, NEXT, read } from './update-helpers.js';
import { inBlock, inSkill, onKitLine, WHY } from './update-merge-paths.js';

const AFTER = { version: NEXT.version, catalog: NEXT.catalog };

function atSkillEnd(dir: string): void {
  edit(dir, WHY, (text) => `${text}\nAsk Ada first.\n`);
}

async function updated(dir: string, args: readonly string[] = []): Promise<number> {
  return (await runUpdate(dir, ['--yes', ...args], { ...NEXT, brand: BRAND })).code;
}

const waits = (dir: string): string[] => installRows(dir, AFTER).filter((row) => row.startsWith('INS-06'));

describe('doctor after an update merged', () => {
  it('finds nothing to do after a clean merge, and says that update merges', async () => {
    const dir = await installed();
    inBlock(dir);
    inSkill(dir);
    expect(await updated(dir)).toBe(0);
    const { findings } = installAt(dir, AFTER);
    expect(findings.map(rowOf)).toEqual([`INS-05 info ${WHY}:-`, 'INS-05 info AGENTS.md:-']);
    for (const { why } of findings) expect(why).toContain('merges our later ones in where it can');
  });

  it('still says that a changed settings entry gets no later kit change', async () => {
    const dir = await installed();
    edit(dir, SETTINGS, (text) => text.replace(/(format-on-edit\.mjs"\s*\],\s*"timeout": )\d+/, '$17'));
    expect(onlyFinding(dir, 'INS-05').why).toBe('update keeps your version, without our later changes.');
  });

  it('warns of a conflict in a skill until it is resolved', async () => {
    const dir = await installed();
    atSkillEnd(dir);
    expect(waits(dir), 'a conflict update has yet to write').toEqual([]);
    expect(await updated(dir)).toBe(2);
    expect(waits(dir)).toEqual([`INS-06 warn ${WHY}:-`]);
    edit(dir, WHY, (text) => text.replace(/^(?:<{7}|\|{7}|={7}|>{7}).*\n/gmu, ''));
    expect(waits(dir)).toEqual([]);
  });

  it('warns of a .rej file while it is there, and not of one from another tool', async () => {
    const dir = await installed();
    onKitLine(dir);
    expect(await updated(dir, ['--conflict', 'rej'])).toBe(2);
    writeFiles(dir, { 'CLAUDE.md.rej': 'left by patch\n' });
    expect(waits(dir)).toEqual(['INS-06 warn AGENTS.md.rej:-']);
    unlinkSync(path.join(dir, 'AGENTS.md.rej'));
    expect(waits(dir)).toEqual([]);
  });

  it('reports a conflict in a memory file once, as MEM-18, with every line to delete', async () => {
    const dir = await installed();
    onKitLine(dir);
    expect(await updated(dir)).toBe(2);
    expect(waits(dir)).toEqual([]);
    const at = read(dir, 'AGENTS.md').split('\n').indexOf('<<<<<<< yours') + 1;
    const found = findingsAt(dir, installAt(dir, AFTER).lock).filter(({ id }) => id === 'MEM-18');
    expect(found.map(({ file, line }) => [file, line])).toEqual([['AGENTS.md', at]]);
    expect(found[0]?.problem).toContain(
      `an unresolved conflict is left in ${BRAND.displayName}'s block "agent-rules"`,
    );
    expect(found[0]?.fix).toContain(`delete the ||||||| line with the old text (line ${String(at + 3)})`);
  });

  it.each(['<<<<<<< yours\n', '=======\n', '>>>>>>> '])(
    'reports what is left of a conflict without its line %j, in a skill and in a memory file',
    async (marker) => {
      const dir = await installed();
      atSkillEnd(dir);
      onKitLine(dir);
      expect(await updated(dir)).toBe(2);
      for (const file of [WHY, 'AGENTS.md']) {
        const kept = read(dir, file).split(/(?<=\n)/u);
        edit(dir, file, () => kept.filter((line) => !line.startsWith(marker)).join(''));
      }
      expect(waits(dir)).toEqual([`INS-06 warn ${WHY}:-`]);
      const found = findingsAt(dir, installAt(dir, AFTER).lock).filter(({ id }) => id === 'MEM-18');
      expect(found.map(({ file }) => file)).toEqual(['AGENTS.md']);
      expect(found[0]?.problem).toContain(
        `of a conflict that update wrote is left in ${BRAND.displayName}'s block`,
      );
    },
  );

  it('takes no example in a code block for a conflict, in a skill or in a memory file', async () => {
    const dir = await installed();
    const example = '\n```text\n<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> branch\n```\n';
    for (const file of [WHY, 'AGENTS.md']) edit(dir, file, (text) => `${text}${example}`);
    expect(installRows(dir).filter((row) => row.startsWith('INS-06'))).toEqual([]);
    expect(findingsAt(dir).filter(({ id }) => id === 'MEM-18')).toEqual([]);
  });
});
