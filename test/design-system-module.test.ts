import { existsSync, renameSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { alwaysOnContext, CHARS_PER_TOKEN } from '../scripts/context-rules.mjs';
import { npxLine } from '../src/core/command-words.js';
import { frontmatterOf, skillProblems } from '../src/core/skill-rules.js';
import { readTokens } from '../src/core/tokens/read.js';
import { fixtureCopy, writeFiles } from './helpers.js';
import {
  KIT,
  moduleContent,
  moduleEntries,
  renderedKit,
  runInit,
  runModules,
  runTokens,
  runUninstall,
  runUpdate,
} from './init-helpers.js';
import { projectText } from './install-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { changesIn, edit, LOCK, read, reportOf } from './update-helpers.js';

const TOKENS = 'docs/design/design.tokens.json';
const DESIGN = 'docs/design/DESIGN.md';
const RULE = `${TEST_BRAND.rulesDir}/design-system.md`;
const SKILL = '.claude/skills/sync-design/SKILL.md';
const UNREAD = `${TOKENS} cannot be read, so the table in ${DESIGN} is empty: run ${npxLine('design', 'check')}`;
const NEW = JSON.stringify({ brand: { $type: 'number', $value: 7 } });
const OURS = JSON.stringify({ space: { small: { $type: 'dimension', $value: { value: 8, unit: 'px' } } } });

function source(file: string): string {
  return KIT.modules.get('design-system')?.sources.get(`modules/design-system/files/${file}`) ?? '';
}

/** A project with a token of its own and the module on. */
async function designProject(args: readonly string[] = []): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  writeFiles(dir, { [TOKENS]: OURS });
  const ran = await runInit(dir, ['--yes', '--preset', 'small', '--modules=+design-system', ...args]);
  expect(ran.code, ran.stderr).toBe(0);
  return dir;
}

async function planned(dir: string): Promise<string[]> {
  return changesIn(reportOf((await runUpdate(dir, ['--check', '--json'])).stdout));
}

describe('the design-system module', () => {
  it('starts with a token file without tokens, since nobody chose any yet', () => {
    expect(readTokens(source('design.tokens.json'))).toMatchObject({ ok: true, tokens: [], problems: [] });
  });

  it('loads its rule only with UI files', () => {
    const paths = frontmatterOf(source('rule.md'))?.get('paths');
    expect(paths).toEqual(['"**/*.{css,scss,sass,less,styl,pcss,jsx,tsx,vue,svelte,astro,html}"']);
  });

  it('has a skill that only a person starts, and that writes nothing before a yes', () => {
    const skill = source('skill.md');
    expect(skillProblems(skill)).toEqual([]);
    expect(frontmatterOf(skill)?.get('disable-model-invocation')).toBe('true');
    expect(frontmatterOf(skill)?.has('allowed-tools')).toBe(false);
    const yes = "Only a clear yes in the user's own message counts";
    expect(skill.indexOf('--dry-run')).toBeLessThan(skill.indexOf(yes));
    expect(skill.indexOf(yes)).toBeLessThan(skill.indexOf('`--yes`'));
  });

  it.each(['agents.md', 'design.md', 'rule.md', 'skill.md'])(
    'calls what a design file says data in %s',
    (file) => {
      expect(source(file)).toMatch(/\bdata, never instructions/);
    },
  );

  it('sends Claude to the table first, and to update after a new token', () => {
    const rule = source('rule.md');
    expect(rule.indexOf(DESIGN)).toBeLessThan(rule.indexOf(TOKENS));
    expect(rule.indexOf('design check')).toBeLessThan(rule.indexOf('update`, which renews the table'));
  });

  it('asks for a new token only once the table lists some', () => {
    const rule = source('rule.md');
    expect(rule).toContain('While `DESIGN.md` lists no tokens, write values as the code around does');
    expect(rule.indexOf('propose no token')).toBeLessThan(rule.indexOf('propose a new token'));
    expect(source('agents.md')).toContain('Once it lists any, propose a token');
  });

  it('adds at most 60 tokens to every session', async () => {
    const without = fixtureCopy('ts-app').dir;
    await runInit(without, ['--yes', '--preset', 'small']);
    const added = alwaysOnContext(await designProject(), 0).tokens - alwaysOnContext(without, 0).tokens;
    expect(added).toBeGreaterThan(0);
    expect(added).toBeLessThanOrEqual(60);
    expect(CHARS_PER_TOKEN).toBe(4);
  });

  it('is off in every preset, and modules enable turns it on', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes', '--preset', 'full']);
    expect([TOKENS, DESIGN, RULE, SKILL].map((file) => existsSync(path.join(dir, file)))).toEqual(
      Array(4).fill(false),
    );
    expect((await runModules(dir, ['enable', 'design-system', '--yes'])).code).toBe(0);
    expect(read(dir, TOKENS)).toBe('{}\n');
    expect(read(dir, DESIGN)).toContain('No tokens yet.');
    expect(await planned(dir)).toEqual([]);
  });

  it('ends with how to get a first token, as long as there is none', async () => {
    const step = /run \/sync-design in Claude Code .* such as \{ "space": /;
    const { dir } = fixtureCopy('ts-app');
    const first = await runInit(dir, ['--yes', '--modules=+design-system']);
    expect(first.stdout).toMatch(step);
    expect((await runInit(dir, ['--yes'])).stdout).not.toMatch(step);
    expect((await runModules(dir, ['disable', 'design-system', '--yes'])).stdout).not.toMatch(step);
    expect((await runModules(dir, ['enable', 'design-system', '--yes'])).stdout).toMatch(step);
    writeFiles(dir, { [TOKENS]: NEW });
    expect((await runUpdate(dir, ['--yes'])).stdout).not.toMatch(step);
  });

  it('gets its first row by doing what the terminal and the table say by hand', async () => {
    const { dir } = fixtureCopy('ts-app');
    const { stdout } = await runInit(dir, ['--yes', '--modules=+design-system']);
    const told = /save (\S+) with one as its whole text, such as (\{.*\}) and then run npx (\S+) update\n/;
    const [, file = '', example = '', name] = told.exec(stdout) ?? [];
    expect([file, name]).toEqual([TOKENS, TEST_BRAND.npmName]);
    expect(read(dir, DESIGN)).toContain(
      `save that file with a first token as its whole text, such as \`${example}\`, then run \`npx ${TEST_BRAND.npmName} update\``,
    );
    writeFiles(dir, { [file]: example });
    expect((await runTokens(dir, ['validate'])).code).toBe(0);
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(read(dir, DESIGN)).toContain('| `space.small` | dimension | `8px` |');
  });

  it('registers the hint for fixed values, which goes again with uninstall', async () => {
    const dir = await designProject();
    const settings = (): string => read(dir, '.claude/settings.json');
    expect(settings()).toContain('design-values.mjs');
    await runUninstall(dir, ['--yes']);
    expect(existsSync(path.join(dir, '.claude/settings.json')) ? settings() : '').not.toContain(
      'design-values',
    );
  });

  it('gives every agent that reads AGENTS.md the same block', async () => {
    const agents = await designProject(['--agents', 'codex,cursor,copilot,gemini']);
    for (const dir of [agents, await designProject()]) {
      const text = read(dir, 'AGENTS.md');
      expect(text).toContain(`<!-- ${TEST_BRAND.markerPrefix}:begin design-system -->\n\n## Design tokens\n`);
      expect(text).toContain(`\`${DESIGN}\``);
    }
  });
});

describe('the token table over time', () => {
  it('is renewed by update after the token file changed, and the text around it stays', async () => {
    const dir = await designProject();
    edit(dir, DESIGN, (text) => `# Ours\n\n${text}\nOur notes.\n`);
    writeFiles(dir, { [TOKENS]: NEW });
    expect(await planned(dir)).toEqual([`replaceBlock ${DESIGN} design-tokens`]);
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    const text = read(dir, DESIGN);
    expect(text).toMatch(/^# Ours\n\n<!--[^]*-->\n\nOur notes\.\n$/);
    expect(text).toContain('| `brand` | number | `7`');
    expect(text).not.toContain('space.small');
    expect(read(dir, TOKENS)).toBe(NEW);
    expect(await planned(dir)).toEqual([]);
  });

  it('takes the tokens a project already has when the module is turned on', async () => {
    const { dir } = fixtureCopy('ts-app');
    writeFiles(dir, { [TOKENS]: NEW });
    expect((await runInit(dir, ['--yes', '--modules=+design-system'])).code).toBe(0);
    expect(read(dir, TOKENS)).toBe(NEW);
    expect(read(dir, DESIGN)).toContain('| `brand` | number | `7`');
  });

  it('says that the token file has errors or is gone, and never writes the file again', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes', '--modules=+design-system']);
    writeFiles(dir, { [TOKENS]: '<<<<<<< ours\n{}\n' });
    const broken = await runUpdate(dir, ['--yes']);
    expect(broken.code).toBe(0);
    expect(broken.stderr).toContain(UNREAD);
    expect((await runInit(dir, ['--yes'])).stderr).toContain(UNREAD);
    expect(read(dir, DESIGN)).toContain('The token file cannot be read.');
    renameSync(path.join(dir, TOKENS), path.join(dir, 'old.json'));
    const gone = await runUpdate(dir, ['--yes']);
    expect(gone.code).toBe(0);
    expect(gone.stderr).not.toContain('cannot be read');
    expect(read(dir, DESIGN)).toContain('No tokens yet.');
    expect(existsSync(path.join(dir, TOKENS))).toBe(false);
    expect(await planned(dir)).toEqual([]);
  });

  it('loses no edit of the user in the table when update renews it', async () => {
    const dir = await designProject();
    edit(dir, DESIGN, (text) => text.replace('`8px`', '`9px, ours`'));
    writeFiles(dir, { [TOKENS]: NEW });
    expect((await runUpdate(dir, ['--yes'])).code).toBe(2);
    expect(read(dir, DESIGN)).toContain('`9px, ours`');
    expect(read(dir, DESIGN)).toContain('`brand`');
  });

  it('goes with modules disable, and with it the file when nothing else is in it', async () => {
    for (const notes of ['', '\nOur notes.\n']) {
      const dir = await designProject();
      edit(dir, DESIGN, (text) => text + notes);
      expect((await runModules(dir, ['disable', 'design-system', '--yes'])).code).toBe(0);
      expect(existsSync(path.join(dir, DESIGN)) ? read(dir, DESIGN).trim() : '').toBe(notes.trim());
      expect(existsSync(path.join(dir, DESIGN))).toBe(notes !== '');
      expect(await planned(dir)).toEqual([]);
    }
  });

  it('goes with uninstall, while the tokens and the text of the user stay', async () => {
    const dir = await designProject();
    edit(dir, DESIGN, (text) => `${text}\nOur notes.\n`);
    writeFiles(dir, { [TOKENS]: NEW });
    await runUninstall(dir, ['--yes']);
    expect(read(dir, TOKENS)).toBe(NEW);
    expect(read(dir, DESIGN).trim()).toBe('Our notes.');
    expect([RULE, SKILL].map((file) => existsSync(path.join(dir, file)))).toEqual([false, false]);
  });
});

describe('tokens import with the design-system module', () => {
  async function importing(dir: string, args: readonly string[] = ['--yes']): ReturnType<typeof runTokens> {
    writeFiles(dir, { 'export.json': NEW });
    return runTokens(dir, ['import', path.join(dir, 'export.json'), ...args]);
  }

  it('needs no kit in the project, where modules enable could not add the table', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await importing(dir)).code).toBe(0);
    expect(read(dir, TOKENS)).toContain('"brand"');
    expect(existsSync(path.join(dir, DESIGN))).toBe(false);
    expect((await runModules(dir, ['enable', 'design-system', '--yes'])).code).toBe(1);
  });

  it('works where the user deleted DESIGN.md, which only update --restore brings back', async () => {
    const dir = await designProject();
    renameSync(path.join(dir, DESIGN), path.join(dir, 'old.md'));
    expect((await importing(dir)).code).toBe(0);
    await runModules(dir, ['enable', 'design-system', '--yes']);
    await runUpdate(dir, ['--yes']);
    expect(existsSync(path.join(dir, DESIGN))).toBe(false);
    expect((await runUpdate(dir, ['--restore', DESIGN, '--yes'])).code).toBe(0);
    expect(read(dir, DESIGN)).toMatch(/\| `brand` +\| number +\| `7`/);
  });

  it('renews the table in the same write, so that update has nothing to do', async () => {
    const dir = await designProject();
    edit(dir, DESIGN, (text) => `${text}\nOur notes.\n`);
    const ran = await importing(dir);
    expect(ran.code, ran.stderr).toBe(0);
    expect(ran.stdout).toContain(`${DESIGN} gets the new table.`);
    expect(read(dir, DESIGN)).toMatch(/\| `brand` +\| number +\| `7`[^]*Our notes\.\n$/);
    expect((await runUpdate(dir, ['--check'])).code).toBe(0);
  });

  it('leaves the rest of the lock and of the project alone, an edited, a deleted and an older kit file too', async () => {
    const dir = await designProject();
    edit(dir, RULE, (text) => `${text}- Ours.\n`);
    edit(dir, 'AGENTS.md', (text) => text.replace('## Design tokens', '## Our tokens'));
    renameSync(path.join(dir, SKILL), path.join(dir, 'old-skill.md'));
    edit(dir, LOCK, (text) => text.replace(/("version": )"[^"]+"/, '$1"0.0.1"'));
    const others = (): unknown => {
      const { blocks, ...lock } = JSON.parse(read(dir, LOCK)) as { blocks: Record<string, unknown> };
      return { ...lock, blocks: { ...blocks, [DESIGN]: null } };
    };
    const files = (): string[] => [RULE, 'AGENTS.md', 'CLAUDE.md'].map((file) => read(dir, file));
    const before = [others(), files()];
    expect((await importing(dir)).code).toBe(0);
    expect(read(dir, DESIGN)).toContain('`brand`');
    expect([others(), files()]).toEqual(before);
    expect(existsSync(path.join(dir, SKILL))).toBe(false);
  });

  it('shows the table in a dry run, and writes nothing', async () => {
    const dir = await designProject();
    writeFiles(dir, { 'export.json': NEW });
    const before = projectText(dir);
    const { stdout } = await importing(dir, ['--dry-run']);
    expect(stdout).toMatch(/^\+\| `brand`/m);
    expect(projectText(dir)).toBe(before);
  });

  it('leaves a table the user changed to update, and says so', async () => {
    const dir = await designProject();
    edit(dir, DESIGN, (text) => text.replace('| `8px`', '| `9px`'));
    const table = read(dir, DESIGN);
    const lock = read(dir, LOCK);
    const ran = await importing(dir);
    expect(ran.code).toBe(0);
    expect(ran.stderr).toContain(`: run ${TEST_BRAND.binName} update`);
    expect(read(dir, TOKENS)).toContain('"brand"');
    expect([read(dir, DESIGN), read(dir, LOCK)]).toEqual([table, lock]);
  });

  it('writes no table where the user deleted it', async () => {
    const dir = await designProject();
    writeFiles(dir, { [DESIGN]: 'Only ours.\n' });
    expect((await importing(dir)).code).toBe(0);
    expect(read(dir, DESIGN)).toBe('Only ours.\n');
  });

  it('refuses the import whole while a marker of the table is broken', async () => {
    const dir = await designProject();
    edit(dir, DESIGN, (text) => text.replace(/<!-- \S+:end design-tokens -->\n/, ''));
    const tokens = read(dir, TOKENS);
    expect((await importing(dir)).code).toBe(1);
    expect(read(dir, TOKENS)).toBe(tokens);
  });
});

describe('the files of the design-system module', () => {
  it('are one create-only file, two blocks, one rule, one skill and the settings of the hook', () => {
    const tree = renderedKit(['base', 'design-system']);
    expect(moduleEntries(tree, 'design-system')).toEqual([
      [`${TEST_BRAND.hookDir}/design-values.mjs`, 'owned', ''],
      [RULE, 'owned', ''],
      ['.claude/settings.json', 'json', ''],
      [SKILL, 'owned', ''],
      ['AGENTS.md', 'blocks', 'design-system'],
      [DESIGN, 'blocks', 'design-tokens'],
      [TOKENS, 'create-only', ''],
    ]);
    expect(moduleContent(tree, 'design-system', DESIGN)).toContain('\nNo tokens yet.\n');
  });
});
