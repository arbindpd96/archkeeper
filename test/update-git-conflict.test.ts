import { describe, expect, it } from 'vitest';
import { initialisedProject, runInit, runUpdate } from './init-helpers.js';
import { configure, edit, kitWith, NEXT, read, reportOf } from './update-helpers.js';
import { WHY } from './update-merge-paths.js';

const AGENTS = 'AGENTS.md';
const BY_HAND = '1 file holds a conflict that git left, for you to resolve by hand:';
const OWN_TEXT = '<<<<<<< HEAD\nUse tabs.\n=======\nUse spaces.\n>>>>>>> origin/main\n';
const MAP_BEGIN = '<!-- acmekit:begin architecture-map -->\n';
const MAP_END = '<!-- acmekit:end architecture-map -->\n';
/** A later kit that changes one skill and nothing in AGENTS.md. */
const ONLY_WHY = {
  version: '1.1.0',
  catalog: kitWith({ 'modules/knowledge/files/skill-why.md': (text) => `${text}\nCite the newest first.\n` }),
};
const EXAMPLE = `\n\`\`\`text\n${OWN_TEXT}\`\`\`\n`;

// The conflict's marker lines around the kit's map block, as a merge of two branches leaves them.
function aroundMapBlock(text: string): string {
  return text
    .replace(MAP_BEGIN, `<<<<<<< HEAD\n${MAP_BEGIN}`)
    .replace(MAP_END, `${MAP_END}=======\nOur own map.\n>>>>>>> origin/main\n`);
}

describe("update while git's own conflict waits in a file with a kit block", () => {
  it("names the file and the lines in doctor's words, and exits 2, with --check too", async () => {
    const dir = await initialisedProject();
    edit(dir, AGENTS, (text) => `${OWN_TEXT}${text}`);
    const before = read(dir, AGENTS);
    for (const flag of ['--check', '--yes']) {
      const { code, stdout } = await runUpdate(dir, [flag]);
      expect(code).toBe(2);
      expect(stdout).toContain(
        `  waits     ${AGENTS}: an unresolved conflict is left in this file (yours: line 2, theirs: line 4), so update leaves the file as it is until you resolve it\n`,
      );
      expect(stdout).toContain(BY_HAND);
      expect(stdout).not.toContain('/resolve');
    }
    expect(read(dir, AGENTS)).toBe(before);
  });

  it.each([[[]], [['--verbose']]])('has one row for it in the plan, with %j', async (more) => {
    const dir = await initialisedProject();
    edit(dir, AGENTS, (text) => `${OWN_TEXT}${text}`);
    const { stdout } = await runUpdate(dir, ['--dry-run', ...more], NEXT);
    const plan = stdout.slice(stdout.indexOf('Plan:'), stdout.indexOf('\n\n', stdout.indexOf('Plan:')));
    const rows = plan.split('\n').filter((line) => line.includes(AGENTS));
    expect(rows).toEqual([expect.stringMatching(/^ {2}waits {5}AGENTS\.md: an unresolved conflict/)]);
  });

  it('shows in the plan what --restore writes into it, beside the conflict that waits', async () => {
    const dir = await initialisedProject();
    const withoutMap = (text: string): string =>
      text.slice(0, text.indexOf(MAP_BEGIN)) + text.slice(text.indexOf(MAP_END) + MAP_END.length);
    edit(dir, AGENTS, (text) => `${OWN_TEXT}${withoutMap(text)}`);
    const { stdout } = await runUpdate(dir, ['--yes', '--restore', AGENTS]);
    expect(stdout).toContain(`  modify    ${AGENTS} (add block architecture-map)\n`);
    expect(stdout).toContain(`  waits     ${AGENTS}: `);
    expect(read(dir, AGENTS)).toContain(MAP_BEGIN);
    expect(read(dir, AGENTS)).toContain(OWN_TEXT);
  });

  it("offers the resolve skill for update's conflict only, in the Next steps of a newer kit", async () => {
    const dir = await initialisedProject();
    edit(dir, AGENTS, (text) => `${OWN_TEXT}${text}`);
    edit(dir, WHY, (text) => `${text}\nAsk Ada first.\n`);
    const { code, stdout } = await runUpdate(dir, ['--yes'], NEXT);
    expect(code).toBe(2);
    expect(stdout).toContain(
      `both changed, by hand or with /resolve in Claude Code:\n  ${WHY}\n  Keep what you want of each conflict`,
    );
    expect(stdout).toContain(
      `  Resolve the conflict that git left, by hand:\n  ${AGENTS}\n  Keep what you want of each conflict`,
    );
    const check = await runUpdate(dir, ['--check'], NEXT);
    expect(check.stdout).toContain(`by hand or with /resolve in Claude Code:\n  ${WHY}\n`);
    expect(check.stdout).toContain(`${BY_HAND}\n  ${AGENTS}\n`);
  });

  it('gives the same advice in init, without the skill', async () => {
    const dir = await initialisedProject();
    edit(dir, AGENTS, (text) => `${OWN_TEXT}${text}`);
    const { stdout } = await runInit(dir, ['--yes']);
    expect(stdout).toContain(`Nothing to change, but ${BY_HAND}\n  ${AGENTS}\n`);
    expect(stdout).not.toContain('/resolve');
  });

  it.each([
    ['that setup adds nothing to', ONLY_WHY, ['Waits']],
    ['that setup adds to as well', NEXT, ['Changed', 'Waits']],
  ])("has a row among every file of setup's plan, for a file %s", async (_, kit, labels) => {
    const dir = await initialisedProject();
    edit(dir, AGENTS, (text) => `${OWN_TEXT}${text}`);
    const before = read(dir, AGENTS);
    const { stdout } = await runInit(dir, [], { ...kit, interactive: true, answers: ['every', false] });
    const every = stdout.slice(stdout.lastIndexOf('.claude/skills/why/SKILL.md'));
    const rows = every.split('\n').filter((line) => line.includes(AGENTS));
    expect(rows.map((row) => row.trim().split(' ')[0])).toEqual(labels);
    expect(read(dir, AGENTS)).toBe(before);
  });

  it('changes nothing in it for a newer kit, updates the other files, and takes it up once it is resolved', async () => {
    const dir = await initialisedProject();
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
    const dir = await initialisedProject();
    edit(dir, AGENTS, aroundMapBlock);
    const before = read(dir, AGENTS);
    expect(before).toContain(`<<<<<<< HEAD\n${MAP_BEGIN}`);
    configure(dir, { modules: { remove: ['architecture-map'] } });
    expect((await runUpdate(dir, ['--yes'])).code).toBe(2);
    expect(read(dir, AGENTS)).toBe(before);
  });

  it('takes an example in a code block of your own text for no conflict', async () => {
    const dir = await initialisedProject();
    edit(dir, AGENTS, (text) => `${text}${EXAMPLE}`);
    const result = await runUpdate(dir, ['--check', '--json']);
    expect([result.code, reportOf(result.stdout).conflicts]).toEqual([0, []]);
  });
});
