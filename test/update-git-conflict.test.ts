import { describe, expect, it } from 'vitest';
import { fixtureCopy } from './helpers.js';
import { runInit, runUpdate } from './init-helpers.js';
import { configure, edit, NEXT, read, reportOf } from './update-helpers.js';

const AGENTS = 'AGENTS.md';
const OWN_TEXT = '<<<<<<< HEAD\nUse tabs.\n=======\nUse spaces.\n>>>>>>> origin/main\n';
const MAP_BEGIN = '<!-- acmekit:begin architecture-map -->\n';
const MAP_END = '<!-- acmekit:end architecture-map -->\n';
const EXAMPLE = `\n\`\`\`text\n${OWN_TEXT}\`\`\`\n`;

async function initialised(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  expect((await runInit(dir, ['--yes'])).code).toBe(0);
  return dir;
}

// The conflict's marker lines around the kit's map block, as a merge of two branches leaves them.
function aroundMapBlock(text: string): string {
  return text
    .replace(MAP_BEGIN, `<<<<<<< HEAD\n${MAP_BEGIN}`)
    .replace(MAP_END, `${MAP_END}=======\nOur own map.\n>>>>>>> origin/main\n`);
}

describe("update while git's own conflict waits in a file with a kit block", () => {
  it("names the file and the lines in doctor's words, and exits 2, with --check too", async () => {
    const dir = await initialised();
    edit(dir, AGENTS, (text) => `${OWN_TEXT}${text}`);
    const before = read(dir, AGENTS);
    for (const flag of ['--check', '--yes']) {
      const { code, stdout } = await runUpdate(dir, [flag]);
      expect(code).toBe(2);
      expect(stdout).toContain(
        `  waits     ${AGENTS}: an unresolved conflict is left in this file (yours: line 2, theirs: line 4), so update leaves the file as it is until you resolve it\n`,
      );
      expect(stdout).toContain('1 file holds a conflict for you to resolve');
    }
    expect(read(dir, AGENTS)).toBe(before);
  });

  it('changes nothing in it for a newer kit, updates the other files, and takes it up once it is resolved', async () => {
    const dir = await initialised();
    edit(dir, AGENTS, (text) => `${OWN_TEXT}${text}`);
    const before = read(dir, AGENTS);
    const waiting = await runUpdate(dir, ['--yes', '--json'], NEXT);
    expect(waiting.code).toBe(2);
    expect(reportOf(waiting.stdout).conflicts).toEqual([AGENTS]);
    expect(read(dir, AGENTS)).toBe(before);
    expect(read(dir, '.claude/skills/why/SKILL.md')).toContain('Cite the newest decision first.');
    edit(dir, AGENTS, (text) => text.replace(OWN_TEXT, 'Use tabs.\n'));
    expect((await runUpdate(dir, ['--yes'], NEXT)).code).toBe(0);
    expect(read(dir, AGENTS)).toContain('## Principles for every change');
    expect((await runUpdate(dir, ['--check'], NEXT)).code).toBe(0);
  });

  it('leaves a kit block between the markers there, though the config now leaves its module out', async () => {
    const dir = await initialised();
    edit(dir, AGENTS, aroundMapBlock);
    const before = read(dir, AGENTS);
    expect(before).toContain(`<<<<<<< HEAD\n${MAP_BEGIN}`);
    configure(dir, { modules: { remove: ['architecture-map'] } });
    expect((await runUpdate(dir, ['--yes'])).code).toBe(2);
    expect(read(dir, AGENTS)).toBe(before);
  });

  it('takes an example in a code block of your own text for no conflict', async () => {
    const dir = await initialised();
    edit(dir, AGENTS, (text) => `${text}${EXAMPLE}`);
    const result = await runUpdate(dir, ['--check', '--json']);
    expect([result.code, reportOf(result.stdout).conflicts]).toEqual([0, []]);
  });
});
