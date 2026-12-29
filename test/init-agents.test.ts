import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { agentsFlag, detectedAgents } from '../src/cli/init-agents.js';
import { fixtureCopy, REPO_ROOT, tempDir, writeFiles } from './helpers.js';
import { filesUnder, projectText } from './install-helpers.js';
import { AGENTS_QUESTION, existingClaudeSetup, runInit, runUninstall, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { CONFIG, kitWith, read } from './update-helpers.js';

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
  it('adds only GEMINI.md and the shared skills to what plain init writes, and a second run changes nothing', async () => {
    const [plain, dir] = [projectOf(fixture), projectOf(fixture)];
    const code = (await runInit(plain, ['--yes'])).code;
    expect((await runInit(dir, ['--yes', '--agents', ALL])).code).toBe(code);
    const added = [...contents(dir)].filter(([file]) => !file.startsWith('.agents/skills/'));
    expect(new Map(added)).toEqual(new Map([...contents(plain), [GEMINI, BLOCK]]));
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

  it('takes a new kit version of the block with update, and loses all of it with uninstall', async () => {
    const dir = projectOf(fixture);
    await runInit(dir, ['--yes', '--agents', 'gemini']);
    const catalog = kitWith({ 'modules/base/files/gemini-import.md': (text) => `${text}@./README.md\n` });
    const next = { catalog, version: '1.1.0' };
    await runUpdate(dir, ['--yes'], next);
    expect(read(dir, GEMINI)).toContain('@./AGENTS.md\n@./README.md\n');
    await runUninstall(dir, ['--yes'], next);
    expect(existsSync(path.join(dir, GEMINI))).toBe(false);
  });

  it('says the block stays when --agents drops gemini, until update takes it out', async () => {
    const dir = projectOf(fixture);
    await runInit(dir, ['--yes', '--agents', 'gemini']);
    const leftover = `GEMINI.md keeps the kit's block until ${TEST_BRAND.binName} update takes out what you did not change.`;
    expect((await runInit(dir, ['--yes', '--agents', 'codex'])).stdout).toContain(leftover);
    expect(read(dir, GEMINI)).toBe(BLOCK);
    await runUpdate(dir, ['--yes']);
    expect(read(dir, GEMINI)).toBe('');
    expect((await runInit(dir, ['--yes', '--agents', 'codex'])).stdout).not.toContain(leftover);
  });
});

describe('GEMINI.md once init wrote it', () => {
  async function withGemini(): Promise<string> {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes', '--agents', 'gemini'])).code).toBe(0);
    return dir;
  }

  it('is recorded off when --agents names other agents only, and stays as it is with no flag', async () => {
    const dir = await withGemini();
    await runInit(dir, ['--yes']);
    expect(geminiOption(dir)).toBe(true);
    await runInit(dir, ['--yes', '--agents', 'codex']);
    expect(geminiOption(dir)).toBe(false);
  });

  it.each([
    ['another import', BLOCK.replace('@./AGENTS.md', '@./OTHER.md')],
    ['no import', BLOCK.replace('@./AGENTS.md\n', '')],
    ['no block', OWN],
  ])('is not said to import AGENTS.md, on any run, once the user leaves %s in it', async (_what, text) => {
    const dir = await withGemini();
    writeFiles(dir, { [GEMINI]: text });
    for (let run = 0; run < 2; run += 1) {
      const { stdout } = await runInit(dir, ['--yes', '--agents', 'gemini']);
      expect(stdout).toContain('reads GEMINI.md, left as it is: check that it imports AGENTS.md');
    }
    expect(read(dir, GEMINI)).toBe(text);
  });

  it('is said to be missing, with the command that restores it, once the user deletes it', async () => {
    const dir = await withGemini();
    unlinkSync(path.join(dir, GEMINI));
    for (let run = 0; run < 2; run += 1) {
      const { stdout } = await runInit(dir, ['--yes', '--agents', 'gemini']);
      expect(stdout).toContain(`run ${TEST_BRAND.binName} update --restore GEMINI.md`);
    }
    await runUpdate(dir, ['--yes', '--restore', GEMINI]);
    expect(read(dir, GEMINI)).toBe(BLOCK);
  });

  it.skipIf(process.platform === 'win32')('is never said to import AGENTS.md through a link', async () => {
    const { dir } = fixtureCopy('ts-app');
    const outside = path.join(tempDir(), 'mine.md');
    writeFileSync(outside, OWN);
    symlinkSync(outside, path.join(dir, GEMINI));
    for (let run = 0; run < 2; run += 1) {
      const { stdout } = await runInit(dir, ['--yes', '--agents', 'gemini']);
      expect(stdout).toContain('which init did not write, so it does not see AGENTS.md');
    }
    expect(readFileSync(outside, 'utf8')).toBe(OWN);
  });

  it.skipIf(process.platform === 'win32').each([
    ['GEMINI.md is a folder', GEMINI],
    ['AGENTS.md is a link out of the project', 'AGENTS.md'],
  ])('is not said to come back with a restore where %s', async (_where, file) => {
    const { dir } = fixtureCopy('ts-app');
    if (file === GEMINI) mkdirSync(path.join(dir, GEMINI));
    else {
      const outside = path.join(tempDir(), 'rules.md');
      writeFileSync(outside, OWN);
      symlinkSync(outside, path.join(dir, file));
    }
    const { stdout } = await runInit(dir, ['--yes', '--agents', 'gemini']);
    expect(stdout).toContain('make GEMINI.md and AGENTS.md regular files in this project');
    expect(stdout).not.toContain('--restore GEMINI.md');
  });

  it('gets no second import where the user already makes it', async () => {
    const { dir } = fixtureCopy('ts-app');
    writeFiles(dir, { [GEMINI]: '# Mine\n\n@./AGENTS.md\n' });
    const result = await runInit(dir, ['--yes', '--agents', 'gemini']);
    expect(read(dir, GEMINI)).toBe('# Mine\n\n@./AGENTS.md\n');
    expect(result.stdout).toContain('reads GEMINI.md, which imports AGENTS.md');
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
    expect(result.asked[0]).toContain('Codex and Gemini CLI (found in this project)');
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

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'passes over a folder it may not read',
    () => {
      const dir = realpathSync.native(tempDir());
      writeFiles(dir, { '.github/copilot-instructions.md': '', [GEMINI]: '' });
      chmodSync(path.join(dir, '.github'), 0o000);
      expect(detectedAgents(dir)).toEqual(['gemini']);
      chmodSync(path.join(dir, '.github'), 0o755);
    },
  );
});

describe("init's report on other agents", () => {
  it('says per agent what it reads and gets, and that the guards are for Claude Code only', async () => {
    const result = await runInit(fixtureCopy('ts-app').dir, ['--yes', '--agents', ALL]);
    const reads = 'reads AGENTS.md as it is';
    expect(result.stdout).toContain(
      [
        'Other agents, by their own documentation:',
        `  Codex           ${reads} and the skills in .agents/skills/`,
        `  Cursor          ${reads} and the skills in .claude/skills/; no file of its own`,
        `  GitHub Copilot  ${reads} and the skills in .claude/skills/; no file of its own`,
        '  Gemini CLI      reads GEMINI.md, which now imports AGENTS.md, and the skills in .agents/skills/',
        '  The guards and memory hooks are built for Claude Code: do not count on them in another agent.',
        "  The hooks may block GitHub Copilot's commands and edits: this is not tested.",
        '',
        'Next steps:',
      ].join('\n'),
    );
  });

  it('says that the hooks may block Copilot only when the run names it', async () => {
    const warning = "may block GitHub Copilot's commands and edits";
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--dry-run', '--agents', 'copilot'])).stdout).toContain(warning);
    expect((await runInit(dir, ['--yes', '--agents', 'codex,cursor,gemini'])).stdout).not.toContain(warning);
  });

  it('names no skills where the setup has none', async () => {
    const args = [
      '--yes',
      '--preset',
      'small',
      '--modules',
      '-feature-memory,-resolve,-doctor-fix',
      '--agents',
      'cursor',
    ];
    const result = await runInit(fixtureCopy('ts-app').dir, args);
    expect(result.stdout).toContain('  Cursor          reads AGENTS.md as it is; no file of its own\n');
  });

  it('says on a second run that GEMINI.md imports AGENTS.md, and shows the notes in --json and --dry-run', async () => {
    const { dir } = fixtureCopy('ts-app');
    const dry = await runInit(dir, ['--dry-run', '--agents', 'gemini']);
    expect(dry.stdout).toContain('which now imports AGENTS.md');
    expect(existsSync(path.join(dir, GEMINI))).toBe(false);
    await runInit(dir, ['--yes', '--agents', 'gemini']);
    const again = await runInit(dir, ['--json', '--agents', 'gemini']);
    const { agents } = JSON.parse(again.stdout) as Json;
    const note = 'reads GEMINI.md, which imports AGENTS.md, and the skills in .agents/skills/';
    expect(agents).toEqual([{ agent: 'gemini', note }]);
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
