import { cpSync, existsSync, readdirSync, readFileSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { differingBytes, mapSome, roundTrip } from '../benchmarks/numbers/round-trip.mjs';
import { BRAND } from '../src/core/brand.js';
import { canSymlink, git, REPO_ROOT, tempDir, tempRepo, writeFiles } from './helpers.js';

const RESOLVER = pathToFileURL(path.join(REPO_ROOT, 'scripts/ts-resolve.mjs')).href;
const KIT = { cli: ['--no-warnings', '--import', RESOLVER, path.join(REPO_ROOT, 'src/cli/bin.ts')] };

// A kit that does one thing per command to the project, whose folder is the last argument.
function standIn(commands: { init?: string; uninstall?: string }): { cli: string[] } {
  const dir = tempDir();
  const script = [
    "import { appendFileSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';",
    'process.chdir(process.argv.at(-1));',
    `if (process.argv[2] === 'init') { ${commands.init ?? ''} }`,
    `if (process.argv[2] === 'uninstall') { ${commands.uninstall ?? ''} }`,
  ];
  writeFiles(dir, { 'kit.mjs': script.join('\n') });
  return { cli: [path.join(dir, 'kit.mjs')] };
}

function exampleWith(files: Record<string, string>): string {
  const dir = tempDir();
  cpSync(path.join(REPO_ROOT, 'examples/ts-app'), dir, { recursive: true });
  writeFiles(dir, files);
  return dir;
}

describe('the round trip: setup, then removal', () => {
  it('gives a project with files of its own back, and names the one byte the kit adds', async () => {
    const dir = exampleWith({
      'CLAUDE.md': '# Mine\n\nNo newline at the end',
      'AGENTS.md': '# My rules\n\n- Keep it small.\n',
      '.gitignore': 'dist/\n',
      '.claude/settings.json': '{\n  "permissions": {\n    "deny": ["Read(private.txt)"]\n  }\n}\n',
    });
    const result = await roundTrip(dir, KIT);
    expect(result.edited).toEqual(
      expect.arrayContaining(['.claude/settings.json', '.gitignore', 'AGENTS.md', 'CLAUDE.md']),
    );
    const { length } = '# Mine\n\nNo newline at the end';
    const claude = result.changed.find(({ file }) => file === 'CLAUDE.md');
    expect(claude).toEqual({ file: 'CLAUDE.md', before: length, after: length + 1, bytes: 1 });
    expect(result.changed.map(({ file }) => file)).not.toContain('AGENTS.md');
    expect(result).toMatchObject({ writtenAgain: [], left: [], gone: [] });
    expect(result.added).toContain(`${BRAND.stateDir}/lock.json`);
    expect(result.added.filter((file) => file.startsWith(`${BRAND.stateDir}/local/`))).toEqual([]);
    expect(result.backup).toBeGreaterThan(0);
  });

  it('only reads the folder it is given', async () => {
    const dir = exampleWith({ 'CLAUDE.md': '# Mine' });
    const listed = readdirSync(dir, { recursive: true }).sort();
    await roundTrip(dir, standIn({ init: "writeFileSync('CLAUDE.md', 'x'); writeFileSync('new.md', 'x');" }));
    expect(readdirSync(dir, { recursive: true }).sort()).toEqual(listed);
    expect(readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8')).toBe('# Mine');
  });

  it('notices a file that is edited, left behind, gone or written by every setup', async () => {
    const dir = tempRepo({ 'a.md': 'one two three\n', 'b.md': 'b\n', 'c.md': 'c\n' });
    const kit = standIn({
      init: "appendFileSync('log.md', 'again\\n'); appendFileSync('c.md', 'kit\\n');",
      uninstall: "writeFileSync('a.md', 'one 2 three\\n'); rmSync('b.md'); writeFileSync('c.md', 'c\\n');",
    });
    expect(await roundTrip(dir, kit)).toEqual({
      files: 3,
      added: ['log.md'],
      edited: ['c.md'],
      writtenAgain: ['c.md', 'log.md'],
      changed: [{ file: 'a.md', before: 14, after: 12, bytes: 3 }],
      left: ['log.md'],
      backup: 0,
      gone: ['b.md'],
    });
  });

  it('notices an edit that keeps the size of a file and puts its old date back', async () => {
    const dir = tempRepo({ 'a.md': 'one\n' });
    const sameDate =
      "writeFileSync('b', 'two\\n'); renameSync('b', 'a.md'); (await import('node:fs')).utimesSync";
    const init = `${sameDate}('a.md', 1, 1);`;
    expect((await roundTrip(dir, standIn({ init }))).edited).toEqual(['a.md']);
  });

  it('counts the backup apart from what is left behind', async () => {
    const folder = `${BRAND.stateDir}/local`;
    const uninstall = `(await import('node:fs')).mkdirSync('${folder}', { recursive: true }); writeFileSync('${folder}/old', '');`;
    expect(await roundTrip(tempRepo({ 'a.md': 'a\n' }), standIn({ uninstall }))).toMatchObject({
      left: [],
      backup: 1,
    });
  });

  it('leaves out what git ignores, and without git the installed packages', async () => {
    const files = {
      '.gitignore': 'out/\n',
      'out/big.js': '1\n',
      'node_modules/a/index.js': '1\n',
      'a.js': '1\n',
    };
    const plain = tempDir();
    writeFiles(plain, files);
    const repo = tempRepo({ ...files, '.gitignore': 'out/\nnode_modules/\n' });
    expect((await roundTrip(repo, standIn({}))).files).toBe(2);
    expect((await roundTrip(plain, standIn({}))).files).toBe(3);
  });

  it('never copies a file that may hold secrets', async () => {
    const secret = ['.env', 'local'].join('.');
    const dir = tempRepo({ [secret]: 'A=1\n', 'a.md': 'a\n' });
    const init = `if ((await import('node:fs')).existsSync('${secret}')) process.exit(1);`;
    expect((await roundTrip(dir, standIn({ init }))).files).toBe(1);
  });

  it.skipIf(!canSymlink())('notices a link that became a file with the same text', async () => {
    const dir = tempRepo({ 'AGENTS.md': 'rules\n' });
    symlinkSync('AGENTS.md', path.join(dir, 'CLAUDE.md'));
    const kit = standIn({ uninstall: "rmSync('CLAUDE.md'); writeFileSync('CLAUDE.md', 'rules\\n');" });
    const { changed } = await roundTrip(dir, kit);
    expect(changed).toMatchObject([{ file: 'CLAUDE.md', before: 'link to AGENTS.md'.length, after: 6 }]);
  });

  it.skipIf(!canSymlink())('copies a link inside the project, never one that leads out of it', async () => {
    const outside = tempDir();
    writeFiles(outside, { 'target.md': 'mine\n' });
    const dir = tempRepo({ 'AGENTS.md': 'rules\n' });
    symlinkSync('AGENTS.md', path.join(dir, 'CLAUDE.md'));
    symlinkSync(path.join(outside, 'target.md'), path.join(dir, 'out.md'));
    symlinkSync(path.relative(dir, outside), path.join(dir, 'folder'));
    git(dir, 'add', '-A');
    const init = "writeFileSync('out.md', 'kit\\n');";
    expect(await roundTrip(dir, standIn({ init }))).toMatchObject({ files: 2, added: ['out.md'] });
    expect(readFileSync(path.join(outside, 'target.md'), 'utf8')).toBe('mine\n');
  });

  it('copies no file that git lists although it was deleted', async () => {
    const dir = tempRepo({ 'a.md': 'a\n', 'b.md': 'b\n' });
    git(dir, 'update-index', '--add', '--cacheinfo', `100644,${'0'.repeat(39)}1,deleted.md`);
    expect(existsSync(path.join(dir, 'deleted.md'))).toBe(false);
    expect((await roundTrip(dir, standIn({}))).files).toBe(2);
  });

  it('fails with the kit’s own message when a command fails', async () => {
    const init = "process.stderr.write('no room\\n'); process.exit(1);";
    await expect(roundTrip(tempRepo({ 'a.md': '' }), standIn({ init }))).rejects.toThrow(
      /init .* ended with 1: no room/,
    );
  });
});

describe('the sums of the round trip', () => {
  it.each([
    ['same', 'same', 0],
    ['text', 'text\n', 1],
    ['', 'new', 3],
    ['aaa', 'aa', 1],
    ['one two three', 'one 2 three', 3],
  ])('counts the bytes that differ between %j and %j', (before, after, bytes) => {
    expect(differingBytes(Buffer.from(before), Buffer.from(after))).toBe(bytes);
  });

  it('works on a few items at once and keeps their order', async () => {
    let running = 0;
    let most = 0;
    const doubled = await mapSome([5, 1, 3, 2], 2, async (item) => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, item));
      running -= 1;
      return item * 2;
    });
    expect(doubled).toEqual([10, 2, 6, 4]);
    expect(most).toBe(2);
  });
});
