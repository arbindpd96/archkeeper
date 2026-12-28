import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { agentsFlag, detectedAgents } from '../src/cli/init-agents.js';
import { fixtureCopy, REPO_ROOT, tempDir, writeFiles } from './helpers.js';
import { filesUnder, projectText } from './install-helpers.js';
import { AGENTS_QUESTION, existingClaudeSetup, runInit, runUninstall, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { CONFIG, configure, kitWith, read, reportOf } from './update-helpers.js';

const FIXTURES = ['ts-app', 'py-app', 'mixed', 'existing-claude-setup'] as const;
const ALL = 'codex,cursor,copilot,gemini';
const GEMINI = 'GEMINI.md';
const marker = (edge: string): string => `<!-- ${TEST_BRAND.markerPrefix}:${edge} agents-import -->`;
const BLOCK = `${marker('begin')}\n\n@./AGENTS.md\n\n${marker('end')}\n`;
const OWN = '# Billing\n\nAnswer in short sentences.\n';

interface Json {
  readonly agents: readonly { readonly agent: string; readonly note: string }[];
}

function projectOf(fixture: (typeof FIXTURES)[number]): string {
  return fixture === 'existing-claude-setup' ? existingClaudeSetup() : fixtureCopy(fixture).dir;
}

function geminiOption(dir: string): unknown {
  const config = JSON.parse(read(dir, CONFIG)) as { options?: { base?: { geminiCli?: unknown } } };
  return config.options?.base?.geminiCli;
}

/** Every file outside the kit's state folder with its text, so two setups can be compared. */
function contents(dir: string): Map<string, string> {
  const files = filesUnder(dir).filter((file) => !file.startsWith(`${TEST_BRAND.stateDir}/`));
  return new Map(files.map((file) => [file, readFileSync(path.join(dir, file), 'utf8')]));
}

describe('--agents', () => {
  it.each([
    ['gemini', ['gemini']],
    [' gemini , codex,gemini', ['codex', 'gemini']],
    [ALL, ['codex', 'cursor', 'copilot', 'gemini']],
  ])('reads %j', (value, agents) => {
    expect(agentsFlag(value)).toEqual(agents);
  });

  it.each(['codex,cline', '', 'Codex'])('refuses %j, naming the flag, before it writes', async (value) => {
    const { dir } = fixtureCopy('ts-app');
    const before = projectText(dir);
    const result = await runInit(dir, ['--yes', '--agents', value]);
    expect(result.code).toBe(1);
    expect(result.stderr).toMatch(/--agents: ".*" is not an agent init knows/);
    expect(result.stderr).toContain('Try: pass one or more of codex,cursor,copilot,gemini');
    expect(projectText(dir)).toBe(before);
  });
});

describe.each(FIXTURES)('init --agents on %s', (fixture) => {
  it('adds only GEMINI.md to what plain init writes, and a second run changes nothing', async () => {
    const [plain, dir] = [projectOf(fixture), projectOf(fixture)];
    const code = (await runInit(plain, ['--yes'])).code;
    expect((await runInit(dir, ['--yes', '--agents', ALL])).code).toBe(code);
    expect(contents(dir)).toEqual(new Map([...contents(plain), [GEMINI, BLOCK]]));
    const before = projectText(dir);
    for (const args of [['--yes', '--agents', ALL], ['--yes']]) {
      const again = await runInit(dir, args);
      expect([again.code, again.stdout.includes('Done.')]).toEqual([code, false]);
    }
    expect((await runUpdate(dir, ['--check'])).code).toBe(code);
    expect(projectText(dir)).toBe(before);
  });

  it('writes no agent file without the flag, even where the project has files of an agent', async () => {
    const dir = projectOf(fixture);
    writeFiles(dir, { '.gemini/settings.json': '{}\n', [GEMINI]: OWN });
    const result = await runInit(dir, ['--yes']);
    expect(read(dir, GEMINI)).toBe(OWN);
    expect(geminiOption(dir)).toBeUndefined();
    expect(result.stdout).not.toContain('Other agents');
  });

  it("keeps the user's own GEMINI.md text through init, update and uninstall", async () => {
    const dir = projectOf(fixture);
    writeFiles(dir, { [GEMINI]: OWN });
    await runInit(dir, ['--yes', '--agents', 'gemini']);
    expect(read(dir, GEMINI)).toBe(`${BLOCK}\n${OWN}`);
    await runUpdate(dir, ['--yes']);
    expect(read(dir, GEMINI)).toBe(`${BLOCK}\n${OWN}`);
    await runUninstall(dir, ['--yes']);
    expect(read(dir, GEMINI)).toBe(OWN);
  });
});

describe('GEMINI.md once init wrote it', () => {
  async function withGemini(): Promise<string> {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes', '--agents', 'gemini'])).code).toBe(0);
    return dir;
  }

  it('goes with uninstall when the kit wrote all of it', async () => {
    const dir = await withGemini();
    expect((await runUninstall(dir, ['--yes'])).code).toBe(0);
    expect(existsSync(path.join(dir, GEMINI))).toBe(false);
  });

  it('takes a new kit version of its block with update', async () => {
    const dir = await withGemini();
    const catalog = kitWith({ 'modules/base/files/gemini-import.md': (text) => `${text}@./README.md\n` });
    const result = await runUpdate(dir, ['--json', '--yes'], { catalog, version: '1.1.0' });
    expect(reportOf(result.stdout).exitCode).toBe(0);
    expect(read(dir, GEMINI)).toContain('@./AGENTS.md\n@./README.md\n');
  });

  it('loses its import with update once the config turns it off', async () => {
    const dir = await withGemini();
    configure(dir, { options: { base: { geminiCli: false } } });
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(read(dir, GEMINI)).toBe('');
  });

  it('is recorded off when --agents names other agents only, and stays as it is with no flag', async () => {
    const dir = await withGemini();
    await runInit(dir, ['--yes']);
    expect(geminiOption(dir)).toBe(true);
    await runInit(dir, ['--yes', '--agents', 'codex']);
    expect(geminiOption(dir)).toBe(false);
  });

  it('gets no second import where the user already makes it, and init says to check', async () => {
    const { dir } = fixtureCopy('ts-app');
    writeFiles(dir, { [GEMINI]: '# Mine\n\n@./AGENTS.md\n' });
    const result = await runInit(dir, ['--yes', '--agents', 'gemini']);
    expect(read(dir, GEMINI)).toBe('# Mine\n\n@./AGENTS.md\n');
    expect(result.stdout).toContain('left as it is: check that it imports AGENTS.md');
  });
});

describe("init's question about other agents", () => {
  it('comes after the preset, defaults to no and writes no agent file on a no', async () => {
    const { dir } = fixtureCopy('ts-app');
    const setup = { interactive: true, answers: ['small', 'no', true], agents: 'none' };
    const result = await runInit(dir, [], setup);
    expect(result.code).toBe(0);
    expect(result.asked[1]).toContain(AGENTS_QUESTION);
    expect(result.defaults[1]).toBe('none');
    expect(existsSync(path.join(dir, GEMINI))).toBe(false);
    expect(geminiOption(dir)).toBeUndefined();
    const again = await runInit(dir, [], { interactive: true, agents: 'none' });
    expect([again.code, again.asked]).toEqual([0, []]);
  });

  it('suggests the agents the project has files of, and does what the flag does', async () => {
    const [asked, flagged] = [fixtureCopy('ts-app').dir, fixtureCopy('ts-app').dir];
    for (const dir of [asked, flagged]) writeFiles(dir, { '.codex/config.toml': '', [GEMINI]: OWN });
    const setup = { interactive: true, answers: ['no', true], agents: 'codex,gemini' };
    const result = await runInit(asked, ['--preset', 'small'], setup);
    expect(result.defaults[0]).toBe('codex,gemini');
    expect(result.asked[0]).toContain('Codex and Gemini CLI (this project has files of it)');
    expect((await runInit(flagged, ['--yes', '--preset', 'small', '--agents', 'codex,gemini'])).code).toBe(0);
    expect(contents(asked)).toEqual(contents(flagged));
  });

  it('is not asked when --agents answers it, and writes nothing when cancelled', async () => {
    const { dir } = fixtureCopy('ts-app');
    const before = projectText(dir);
    const setup = { interactive: true, answers: ['small'], agents: null };
    const cancelled = await runInit(dir, [], setup);
    expect(cancelled.code).toBe(1);
    expect(projectText(dir)).toBe(before);
    const given = { interactive: true, answers: ['no', true], agents: 'none' };
    const result = await runInit(dir, ['--preset', 'small', '--agents', 'codex'], given);
    expect(result.asked.some((question) => question.startsWith(AGENTS_QUESTION))).toBe(false);
  });

  it('detects each agent by its own files, and none in an empty folder', () => {
    const dir = realpathSync.native(tempDir());
    expect(detectedAgents(dir)).toEqual([]);
    mkdirSync(path.join(dir, '.cursor'));
    writeFiles(dir, { '.github/workflows/ci.yml': '' });
    expect(detectedAgents(dir)).toEqual(['cursor']);
    writeFiles(dir, { '.github/copilot-instructions.md': '' });
    mkdirSync(path.join(dir, '.codex'));
    writeFileSync(path.join(dir, GEMINI), '');
    expect(detectedAgents(dir)).toEqual(['codex', 'cursor', 'copilot', 'gemini']);
  });
});

describe("init's report on other agents", () => {
  it('says per agent what it reads and gets, and that the guards are for Claude Code only', async () => {
    const result = await runInit(fixtureCopy('ts-app').dir, ['--yes', '--agents', ALL]);
    const reads = 'reads AGENTS.md as it is';
    expect(result.stdout).toContain(
      [
        'Other agents, by their own documentation:',
        `  Codex           ${reads}; no file of its own`,
        `  Cursor          ${reads} and the skills in .claude/skills/; no file of its own`,
        `  GitHub Copilot  ${reads} and the skills in .claude/skills/; no file of its own`,
        '  Gemini CLI      reads GEMINI.md, which gets an import of AGENTS.md',
        '  The guards and memory hooks are for Claude Code only: do not count on them in another agent.',
        '',
        'Next steps:',
      ].join('\n'),
    );
  });

  it('names no skills where the setup has none', async () => {
    const args = ['--yes', '--preset', 'small', '--modules', '-feature-memory', '--agents', 'cursor'];
    const result = await runInit(fixtureCopy('ts-app').dir, args);
    expect(result.stdout).toContain('  Cursor          reads AGENTS.md as it is; no file of its own\n');
  });

  it('says on a second run that GEMINI.md imports AGENTS.md, and shows the notes in --json and --dry-run', async () => {
    const { dir } = fixtureCopy('ts-app');
    const dry = await runInit(dir, ['--dry-run', '--agents', 'gemini']);
    expect(dry.stdout).toContain('which gets an import of AGENTS.md');
    expect(existsSync(path.join(dir, GEMINI))).toBe(false);
    await runInit(dir, ['--yes', '--agents', 'gemini']);
    const again = await runInit(dir, ['--json', '--agents', 'gemini']);
    const { agents } = JSON.parse(again.stdout) as Json;
    expect(agents).toEqual([{ agent: 'gemini', note: 'reads GEMINI.md, which imports AGENTS.md' }]);
  });

  it("prints what adapters.tape greps and waits for, within the frame's 100 columns", async () => {
    const tape = readFileSync(path.join(REPO_ROOT, 'docs/media/tapes/adapters.tape'), 'utf8');
    const waits = [...tape.matchAll(/^Wait\+Screen \/(.+)\/$/gm)].map(([, text]) => text);
    const { dir } = fixtureCopy('ts-app');
    const { stdout } = await runInit(dir, ['--yes', '--agents', ALL]);
    const lines = stdout.split('\n');
    const start = lines.findIndex((line) => line.includes('Other agents'));
    const shown = lines.slice(start, start + 6);
    expect(shown.filter((line) => line.length > 100)).toEqual([]);
    expect(waits).toHaveLength(2);
    expect(shown.at(-1)).toContain(waits[0]);
    expect(read(dir, GEMINI)).toContain(waits[1]);
  });
});
