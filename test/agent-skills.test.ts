import { existsSync, mkdirSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { npxLine } from '../src/core/command-words.js';
import { kitScope, renderTemplate } from '../src/core/template.js';
import { fixtureCopy, REPO_ROOT, writeFiles } from './helpers.js';
import { existingClaudeSetup, KIT, runInit, runUninstall, runUpdate } from './init-helpers.js';
import { filesUnder, projectText } from './install-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { CONFIG, edit, kitWith, LOCK, read } from './update-helpers.js';

const FIXTURES = ['ts-app', 'py-app', 'mixed', 'existing-claude-setup'] as const;
const SKILLS = ['decide', 'map', 'save', 'start', 'why'];
const PAGE = 'docs/other-agents.md';
const shared = (name: string): string => `.agents/skills/${name}/SKILL.md`;
const claude = (name: string): string => `.claude/skills/${name}/SKILL.md`;
const NEXT = {
  catalog: kitWith({ 'modules/knowledge/files/skill-why.md': (text) => `${text}\nCite the newest first.\n` }),
  version: '1.1.0',
};

function projectOf(fixture: (typeof FIXTURES)[number]): string {
  return fixture === 'existing-claude-setup' ? existingClaudeSetup() : fixtureCopy(fixture).dir;
}

/** The kit's version of a skill in `.claude/skills/`: its sidecar where the project has a skill of that name. */
function kitSkill(dir: string, name: string): string {
  const sidecar = `${claude(name)}${TEST_BRAND.sidecarSuffix}`;
  return read(dir, existsSync(path.join(dir, sidecar)) ? sidecar : claude(name));
}

function sharedFiles(dir: string): string[] {
  return filesUnder(dir).filter((file) => file.startsWith('.agents/'));
}

describe('the skills for Codex and Gemini CLI', () => {
  // /resolve, /fix and /sync-design write files. Nobody knows yet whether these agents let only the user start
  // a skill.
  it('come from the one template of each kit skill but the three that write, whichever module owns it', () => {
    const claudeOnly = ['resolve', 'doctor-fix', 'design-system'];
    const modules = [...KIT.modules.values()].filter(({ manifest }) => !claudeOnly.includes(manifest.id));
    expect(modules).toHaveLength(KIT.modules.size - claudeOnly.length);
    for (const { manifest } of modules) {
      const sources = (folder: string): (string | undefined)[] =>
        manifest.files.filter((file) => file.to.startsWith(folder)).map((file) => file.from);
      expect(sources('.agents/skills/')).toEqual(sources('.claude/skills/'));
    }
  });

  it('are all but the ones the page on other agents names', () => {
    const targets = [...KIT.modules.values()].flatMap(({ manifest }) =>
      manifest.files.map(({ to }) => renderTemplate(to, kitScope(TEST_BRAND), manifest.id)),
    );
    const missing = targets
      .map((file) => /^\.claude\/skills\/([^/]+)\/SKILL\.md$/u.exec(file)?.[1])
      .filter((name) => name !== undefined && !targets.includes(shared(name)));
    const [, named = ''] = /get each skill\b.*? but (.+?) in `\.agents/u.exec(read(REPO_ROOT, PAGE)) ?? [];
    const names = [...named.matchAll(/`\/([^`]+)`/gu)].map(([, name]) => name);
    expect(names.sort()).toEqual(missing.sort());
  });
});

describe.each(FIXTURES)('init --agents codex on %s', (fixture) => {
  it('writes each skill byte for byte as in .claude/skills/, and a second run changes nothing', async () => {
    const dir = projectOf(fixture);
    const { code } = await runInit(dir, ['--yes', '--agents', 'codex']);
    expect(sharedFiles(dir)).toEqual(SKILLS.map(shared));
    for (const name of SKILLS) expect(read(dir, shared(name))).toBe(kitSkill(dir, name));
    const before = projectText(dir);
    expect((await runInit(dir, ['--yes', '--agents', 'codex'])).code).toBe(code);
    expect((await runUpdate(dir, ['--check'])).code).toBe(code);
    expect(projectText(dir)).toBe(before);
  });

  it('takes a new kit version with update, and removes them all with uninstall', async () => {
    const dir = projectOf(fixture);
    await runInit(dir, ['--yes', '--agents', 'codex']);
    await runUpdate(dir, ['--yes'], NEXT);
    expect(read(dir, shared('why'))).toContain('Cite the newest first.');
    expect(read(dir, shared('why'))).toBe(kitSkill(dir, 'why'));
    await runUninstall(dir, ['--yes'], NEXT);
    expect(existsSync(path.join(dir, '.agents'))).toBe(false);
  });

  it("keeps the user's own skill of the same name through init, update and uninstall", async () => {
    const dir = projectOf(fixture);
    const own = { [shared('why')]: '# My why\n', [shared('mine')]: '# Mine\n' };
    writeFiles(dir, own);
    const result = await runInit(dir, ['--yes', '--agents', 'codex']);
    expect([result.code, read(dir, shared('why'))]).toEqual([2, '# My why\n']);
    await runUpdate(dir, ['--yes'], NEXT);
    expect(read(dir, shared('why'))).toBe('# My why\n');
    await runUninstall(dir, ['--yes'], NEXT);
    expect(sharedFiles(dir)).toEqual(Object.keys(own).sort());
    expect(read(dir, shared('why'))).toBe('# My why\n');
  });

  it('stay when --agents drops codex, which init says, until update removes those left unchanged', async () => {
    const dir = projectOf(fixture);
    await runInit(dir, ['--yes', '--agents', 'codex']);
    edit(dir, shared('decide'), (text) => `${text}\nMine.\n`);
    const { stdout } = await runInit(dir, ['--yes', '--agents', 'cursor']);
    expect(stdout).toContain(`.agents/skills/ keeps the kit's skills until ${npxLine('update')}`);
    expect(sharedFiles(dir)).toEqual(SKILLS.map(shared));
    await runUpdate(dir, ['--yes']);
    expect(sharedFiles(dir)).toEqual([shared('decide')]);
    expect(existsSync(path.join(dir, claude('why')))).toBe(true);
  });
});

describe('init --agents and the shared skills', () => {
  it.each([
    ['gemini', SKILLS.map(shared)],
    ['cursor,copilot', []],
  ])('for %s writes the copies only where the agent needs them', async (agents, files) => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes', '--agents', agents]);
    expect(sharedFiles(dir)).toEqual(files);
  });

  it('writes only the skills of the modules in the preset, and a later module brings its own', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes', '--preset', 'small', '--agents', 'codex']);
    expect(sharedFiles(dir)).toEqual([shared('save'), shared('start')]);
    await runInit(dir, ['--yes', '--modules', '+knowledge']);
    expect(sharedFiles(dir)).toEqual([shared('decide'), shared('save'), shared('start'), shared('why')]);
  });

  it.each(KIT.agents.map(({ id }) => id))(
    'are reported for %s in the folder it gets them in',
    async (agent) => {
      const { dir } = fixtureCopy('ts-app');
      const { stdout } = await runInit(dir, ['--yes', '--agents', agent]);
      const folder = sharedFiles(dir).length > 0 ? '.agents/skills/' : '.claude/skills/';
      expect(stdout).toContain(` and the skills in ${folder}`);
    },
  );

  it('records nothing when the agents named need no copy', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes', '--agents', 'cursor']);
    expect(read(dir, CONFIG)).not.toContain('sharedSkills');
  });
});

describe.skipIf(process.platform === 'win32')('.agents/skills linked to .claude/skills', () => {
  async function linkedProject(): Promise<string> {
    const { dir } = fixtureCopy('ts-app');
    mkdirSync(path.join(dir, '.agents'));
    mkdirSync(path.join(dir, '.claude/skills'), { recursive: true });
    symlinkSync('../.claude/skills', path.join(dir, '.agents/skills'));
    expect((await runInit(dir, ['--yes', '--agents', 'codex'])).code).toBe(0);
    return dir;
  }

  it("never costs Claude Code its skills when update drops Codex's", async () => {
    const dir = await linkedProject();
    const { stdout } = await runInit(dir, ['--yes', '--agents', 'cursor']);
    expect(stdout).not.toContain("keeps the kit's skills");
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    for (const name of SKILLS) expect(existsSync(path.join(dir, claude(name)))).toBe(true);
    expect((await runUpdate(dir, ['--check'])).code).toBe(0);
    expect(read(dir, LOCK)).not.toContain('.agents/');
  });

  it('leaves nothing for uninstall to call changed after a later kit version', async () => {
    const dir = await linkedProject();
    await runInit(dir, ['--yes', '--agents', 'cursor'], NEXT);
    await runUpdate(dir, ['--yes'], NEXT);
    const { code, stdout } = await runUninstall(dir, ['--yes'], NEXT);
    expect(code).toBe(0);
    expect(stdout).not.toContain('the user changed it');
    for (const name of SKILLS) expect(existsSync(path.join(dir, claude(name)))).toBe(false);
  });

  it('takes a new kit version, and uninstall removes each skill once', async () => {
    const dir = await linkedProject();
    expect((await runUpdate(dir, ['--yes'], NEXT)).code).toBe(0);
    expect(read(dir, claude('why'))).toContain('Cite the newest first.');
    expect((await runUninstall(dir, ['--yes'], NEXT)).code).toBe(0);
    for (const name of SKILLS) expect(existsSync(path.join(dir, claude(name)))).toBe(false);
  });
});
