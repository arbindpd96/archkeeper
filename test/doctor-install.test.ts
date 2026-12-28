import { readdirSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { contentHash } from '../src/core/hash.js';
import { canSymlink, fixtureCopy, git, realTemp, writeFiles } from './helpers.js';
import {
  CONFIG,
  GUARD,
  installAt,
  installed,
  installRows,
  LOCK,
  onlyFinding,
  SETTINGS,
  treeOf,
  WHY,
} from './doctor-install-helpers.js';
import { doneCode, existingClaudeSetup, runInit } from './init-helpers.js';
import { disarmGuardBash, edit, kitWith, read } from './update-helpers.js';

const UPDATE = `npx ${BRAND.npmName} update`;

function configure(dir: string, change: (config: Record<string, unknown>) => object): void {
  edit(dir, CONFIG, (text) => JSON.stringify(change(JSON.parse(text) as Record<string, unknown>)));
}

/** Adds a file to the lock that the kit never wrote. */
function addToLock(dir: string, file: string): void {
  const entry = { module: 'base', strategy: 'owned', base: contentHash('Old.\n') };
  edit(dir, LOCK, (text) => {
    const lock = JSON.parse(text) as { files: Record<string, object> };
    return JSON.stringify({ ...lock, files: { ...lock.files, [file]: entry } });
  });
}

describe('doctorInstall on a fresh init (#42)', () => {
  it.each(['small', 'medium', 'full'])('finds no error with preset %s', async (preset) => {
    for (const name of ['ts-app', 'py-app', 'mixed']) {
      const { dir } = fixtureCopy(name);
      await runInit(dir, ['--yes', '--preset', preset], { brand: BRAND });
      expect(installRows(dir), name).toEqual([]);
    }
    const dir = existingClaudeSetup();
    const { code } = await runInit(dir, ['--yes', '--preset', preset], { brand: BRAND });
    expect(code).toBe(doneCode('existing-claude-setup', preset));
    expect(installRows(dir)).toEqual(code === 2 ? [`INS-06 warn ${WHY}${BRAND.sidecarSuffix}:-`] : []);
  });

  it('writes nothing and gives the lock', async () => {
    const dir = await installed();
    edit(dir, WHY, (text) => `${text}\nMine.\n`);
    const before = treeOf(dir);
    expect(installAt(dir).lock?.kit.version).toBe('1.0.0');
    expect(treeOf(dir)).toEqual(before);
  });
});

describe('INS-03: a lock or a config that cannot be compared', () => {
  it('reports git conflict markers in the lock', async () => {
    const dir = await installed();
    edit(dir, LOCK, (text) => `<<<<<<< HEAD\n${text}=======\n${text}>>>>>>> other\n`);
    const found = onlyFinding(dir, 'INS-03');
    expect(found).toMatchObject({ severity: 'error', file: LOCK });
    expect(found.fix).toContain(UPDATE);
    expect(installAt(dir).lock).toBeUndefined();
  });

  it('reports a lock that a newer kit wrote', async () => {
    const dir = await installed();
    const found = onlyFinding(dir, 'INS-03', { version: '0.9.0' });
    expect(found).toMatchObject({ severity: 'error', file: LOCK });
    expect(found.problem).toContain('newer than this one');
    expect(found.problem).not.toContain(LOCK);
  });

  it('names the line of a syntax error, and quotes nothing of the file', async () => {
    const dir = await installed();
    edit(dir, SETTINGS, (text) => text.replace('{\n', '{\n  "hunter2": hunter2,\n'));
    const found = onlyFinding(dir, 'INS-03');
    expect(found).toMatchObject({ severity: 'error', file: SETTINGS, line: 2 });
    expect(JSON.stringify(found)).not.toContain('hunter2');
  });

  it('reports a missing config and a missing lock', async () => {
    const dir = await installed();
    renameSync(path.join(dir, LOCK), path.join(dir, 'lock.away'));
    expect(onlyFinding(dir, 'INS-03')).toMatchObject({ severity: 'warn', file: LOCK });
    renameSync(path.join(dir, CONFIG), path.join(dir, 'config.away'));
    expect(onlyFinding(dir, 'INS-03')).toMatchObject({ severity: 'error', file: CONFIG });
  });

  it('never opens a file with a secret name that the lock lists', async () => {
    const dir = await installed();
    addToLock(dir, 'secrets.json');
    expect(onlyFinding(dir, 'INS-03')).toMatchObject({ severity: 'error', file: LOCK });
  });

  it.each([SETTINGS, LOCK, `${BRAND.stateDir}/config.json`])(
    'survives a %s nested too deeply to parse',
    async (file) => {
      const dir = await installed();
      writeFiles(dir, { [file]: `{"mcpServers":${'['.repeat(100_000)}${']'.repeat(100_000)}}` });
      const found = onlyFinding(dir, 'INS-03');
      expect([found.severity, found.file]).toEqual(['error', file]);
      expect(found.problem).toContain('nests more than 500 levels');
    },
  );
});

describe('INS-04 and INS-05: what update would do, and drift', () => {
  it('says once that another version wrote the install', async () => {
    const dir = await installed();
    const catalog = kitWith({ 'modules/base/files/agents.md': (text) => `${text}\nMore.\n` });
    const rows = installRows(dir, { version: '1.1.0', catalog });
    expect(rows).toEqual([`INS-04 info ${LOCK}:-`]);
    expect(onlyFinding(dir, 'INS-04', { version: '1.1.0' }).problem).toContain('version 1.0.0 wrote');
  });

  it('reports a file, a block and an entry that are gone', async () => {
    const dir = await installed();
    rmSync(path.join(dir, WHY));
    edit(dir, 'CLAUDE.md', () => '# Mine\n');
    edit(dir, SETTINGS, (text) => text.replaceAll('format-on-edit', 'mine'));
    const rows = installRows(dir).filter((row) => row.startsWith('INS-05'));
    expect(rows).toEqual([`INS-05 warn ${WHY}:-`, 'INS-05 warn CLAUDE.md:-', `INS-05 warn ${SETTINGS}:-`]);
  });

  it('gives information for what the user changed, and none for a doc the kit wrote once', async () => {
    const dir = await installed();
    edit(dir, WHY, (text) => `${text}\nMine.\n`);
    edit(dir, 'docs/decisions.md', (text) => `${text}\nMine.\n`);
    edit(dir, 'AGENTS.md', (text) => text.replace('## Principles', '## Rules'));
    expect(installRows(dir)).toEqual([`INS-05 info ${WHY}:-`, 'INS-05 info AGENTS.md:-']);
  });

  it('takes neither the personal settings nor a retired file for drift', async () => {
    const dir = await installed();
    writeFiles(dir, { '.claude/settings.local.json': '{ "env": { "TOKEN": "hunter2" } }\n' });
    expect(installRows(dir)).toEqual([]);
    const retired = '.claude/skills/old/SKILL.md';
    addToLock(dir, retired);
    const catalog = kitWith({
      'modules/base/module.json': (text) =>
        text.replace('"requires": [],', `"requires": [], "retired": ["${retired}"],`),
    });
    const missingCopy = `INS-07 warn ${BRAND.stateDir}/base:-`;
    expect(installRows(dir, { catalog })).toEqual([`INS-04 info ${LOCK}:-`, missingCopy]);
    expect(installRows(dir)).toEqual([`INS-05 info ${LOCK}:-`, missingCopy]);
    expect(JSON.stringify(installAt(dir))).not.toMatch(/hunter2|TOKEN|settings\.local/);
  });
});

describe('INS-07: base copies', () => {
  function blobs(dir: string): string[] {
    return readdirSync(path.join(dir, BRAND.stateDir, 'base'));
  }

  it('reports a copy that does not hold what its name says', async () => {
    const dir = await installed();
    const [first = ''] = blobs(dir);
    writeFiles(dir, { [`${BRAND.stateDir}/base/${first}`]: 'not gzip' });
    const found = onlyFinding(dir, 'INS-07');
    expect(found).toMatchObject({ severity: 'error', file: `${BRAND.stateDir}/base/${first}` });
  });

  it('warns of copies that are missing', async () => {
    const dir = await installed();
    renameSync(path.join(dir, BRAND.stateDir, 'base'), path.join(dir, 'base-away'));
    const found = onlyFinding(dir, 'INS-07');
    expect(found).toMatchObject({ severity: 'warn', file: `${BRAND.stateDir}/base` });
    expect(found.problem).toContain('are missing');
  });
});

describe('INS-10 and INS-14: protections', () => {
  it('names each gap once, with the words update uses', async () => {
    const dir = await installed();
    edit(dir, SETTINGS, (text) => text.replace('      "Bash(rm -rf:*)",\n', ''));
    const found = onlyFinding(dir, 'INS-10');
    expect(found).toMatchObject({ severity: 'warn', file: SETTINGS });
    expect(found.problem).toBe(`${SETTINGS} lacks the safety deny rule Bash(rm -rf:*).`);
    expect(installRows(dir).filter((row) => row.startsWith('INS-05'))).toEqual([]);
  });

  it.each(['1.0.0', '1.1.0'])(
    'reports a guard that never fires although the lock vouches for it, run by kit %s',
    async (version) => {
      const dir = await installed();
      disarmGuardBash(dir, BRAND);
      const found = onlyFinding(dir, 'INS-10', { version });
      expect(found).toMatchObject({ severity: 'warn', file: SETTINGS });
      expect(found.problem).toContain('the safety guard guard-bash as only the lock says');
      expect(found.fix).toContain('see in git who changed it and the lock');
    },
  );

  it('reports guards that disableAllHooks turns off', async () => {
    const dir = await installed();
    edit(dir, SETTINGS, (text) => text.replace('{\n', '{\n  "disableAllHooks": true,\n'));
    const rows = installRows(dir).filter((row) => row.startsWith('INS-10'));
    expect(rows).toHaveLength(2);
  });

  it('says that the config leaves the safety module out', async () => {
    const dir = await installed();
    configure(dir, (config) => ({ ...config, modules: { remove: ['safety'] } }));
    expect(onlyFinding(dir, 'INS-10')).toMatchObject({ severity: 'info', file: CONFIG });
  });

  it('warns when git tracks the local state, and says when git gives no answer', async () => {
    const dir = await installed();
    const file = `${BRAND.stateDir}/local/active-feature`;
    writeFiles(dir, { [file]: 'x\n' });
    expect(installRows(dir)).toEqual([]);
    git(dir, 'add', '-f', file);
    expect(onlyFinding(dir, 'INS-14').severity).toBe('warn');
    writeFiles(dir, { '.git/index': 'broken' });
    expect(onlyFinding(dir, 'INS-14').severity).toBe('info');
  });
});

describe('what the checks look at', () => {
  it('asks git only about the state folder, and never needs the home folder or the tracked files', async () => {
    const dir = await installed();
    const file = 'docs/architecture.md';
    rmSync(path.join(dir, file));
    edit(dir, LOCK, (text) => {
      const lock = JSON.parse(text) as { files: Record<string, object> };
      const files = Object.entries(lock.files).filter(([name]) => name !== file);
      return JSON.stringify({ ...lock, files: Object.fromEntries(files) });
    });
    const asked: (readonly string[])[] = [];
    const rows = installRows(dir, { onTracked: (folders) => asked.push(folders) });
    expect(rows).toEqual([`INS-04 info ${LOCK}:-`]);
    expect(asked).toEqual([[`${BRAND.stateDir}/local`]]);
  });
});

describe('the programs', () => {
  const none = { selfTest: () => 0 };

  it('reports the versions of node and claude', async () => {
    const dir = await installed();
    const rows = (node: string | null | undefined, claude: string | null | undefined): string[] =>
      installRows(dir, { programs: { ...none, version: (name) => (name === 'node' ? node : claude) } });
    expect(rows('20.1.0', '2.1.276')).toEqual(['INS-01 error -:-', 'INS-02 error -:-']);
    expect(rows(undefined, '2.1.277')).toEqual(['INS-01 warn -:-', 'INS-02 warn -:-']);
    expect(rows(null, null)).toEqual(['INS-01 info -:-', 'INS-02 info -:-']);
    expect(rows('24.4.1', undefined)).toEqual(['INS-02 info -:-']);
    expect(rows('26.0.0', '2.1.283')).toEqual([]);
  });
});

describe.runIf(canSymlink())('settings that are links', () => {
  it('reads them through a link in the project, as Claude Code does, so no guard is called missing', async () => {
    const dir = await installed();
    renameSync(path.join(dir, SETTINGS), path.join(dir, 'shared.json'));
    symlinkSync('../shared.json', path.join(dir, SETTINGS));
    writeFiles(dir, { [GUARD]: '// weak\n' });
    const rows = installRows(dir);
    expect(rows.filter((row) => row.startsWith('INS-10'))).toEqual([]);
    expect(rows).toContain(`INS-08 error ${GUARD}:-`);
  });

  it('says that it could not check any that lead out of the project', async () => {
    const dir = await installed();
    const away = realTemp({ 'one.json': '{ "autoMode": {} }\n' });
    const local = '.claude/settings.local.json';
    rmSync(path.join(dir, SETTINGS));
    for (const file of [SETTINGS, local]) symlinkSync(path.join(away, 'one.json'), path.join(dir, file));
    const rows = installRows(dir);
    expect(rows).toContain(`INS-11 info ${SETTINGS}:-`);
    expect(rows).toContain(`INS-08 info ${local}:-`);
    expect(rows.filter((row) => /error|INS-10/.test(row))).toEqual([]);
  });
});

describe('a finding in a file only this machine has', () => {
  it('is local', async () => {
    const dir = await installed();
    edit(dir, '.gitignore', (text) => `${text}\n.claude/\n`);
    edit(dir, WHY, (text) => `${text}\nMine.\n`);
    expect(onlyFinding(dir, 'INS-05').local).toBe(true);
  });

  it.runIf(canSymlink())('does not read the lock or a kit file through a link', async () => {
    const dir = await installed();
    const away = realTemp({ 'guard.mjs': 'process.exit(0);\n' });
    rmSync(path.join(dir, GUARD));
    symlinkSync(path.join(away, 'guard.mjs'), path.join(dir, GUARD));
    expect(read(dir, GUARD)).toContain('exit');
    expect(onlyFinding(dir, 'INS-08')).toMatchObject({ severity: 'error', file: GUARD });
  });
});
