import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { addSubmodule, git, REPO_ROOT, runScript, tempDir, writeFiles, type RunResult } from './helpers.js';

const LIMITS = {
  fetchMb: 5,
  fetchSeconds: 60,
  files: 100,
  checkoutMb: 5,
  doctorSeconds: 60,
  slowSeconds: 60,
};

// Stands in for the built CLI: it acts as the project's `mode` file says, and reports what it could see and do.
const DOCTOR = `
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const project = process.argv[process.argv.indexOf('--cwd') + 1];
const [mode, ...findings] = readFileSync(path.join(project, 'mode'), 'utf8').trim().split(' ');
if (mode === 'hang') setInterval(() => {}, 1000);
else if (mode === 'crash') throw new Error('text of the repository');
else {
  const attempt = (file) => {
    try {
      writeFileSync(file, '');
      return 'written';
    } catch (error) {
      return error.code;
    }
  };
  console.log(JSON.stringify({
    command: 'doctor',
    exitCode: mode === 'misreport' ? 1 : 0,
    findings: findings.map((found) => {
      const [id, severity] = found.split('=');
      return { id, severity, file: 'CLAUDE.md', problem: 'text of the repository' };
    }),
    seen: {
      variables: Object.keys(process.env),
      home: process.env.HOME,
      files: readdirSync(project, { recursive: true }).filter((file) => !file.startsWith('.git' + path.sep)),
      filtered: readFileSync(path.join(project, 'mode'), 'utf8'),
      write: attempt(path.join(project, 'planted')),
      writeHome: attempt(path.join(process.env.HOME, 'planted')),
    },
  }));
}
`;

interface Seen {
  readonly variables: string[];
  readonly home: string;
  readonly files: string[];
  readonly filtered: string;
  readonly write: string;
  readonly writeHome: string;
}

interface Entry {
  readonly name: string;
  readonly address: string;
  readonly commit: string;
  readonly licence: string;
  readonly why: string;
}

const entry = (name: string, commit: string): Entry => ({
  name,
  address: `https://github.com/example/${name}`,
  commit,
  licence: 'MIT',
  why: 'a stand-in',
});

/** A folder of stand-in repositories, which the script fetches from instead of from GitHub. */
class Corpus {
  readonly dir = tempDir();
  readonly entries: Entry[] = [];

  /** Adds a repository with these files as its only commit; `extend` may change it before the commit. */
  add(name: string, files: Record<string, string>, extend?: (repo: string) => void): this {
    const repo = path.join(this.dir, 'mirror', name);
    writeFiles(repo, files);
    git(repo, 'init', '-q', '-b', 'main');
    extend?.(repo);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'init');
    this.entries.push(entry(name, git(repo, 'rev-parse', 'HEAD').trim()));
    return this;
  }

  run({ limits = {}, args = [], env = {}, doctor = DOCTOR }: RunOptions = {}): RunResult {
    writeFiles(this.dir, {
      'doctor.mjs': doctor,
      'list.json': JSON.stringify({ limits: { ...LIMITS, ...limits }, repositories: this.entries }),
      'temp/.keep': '',
    });
    const at = (name: string): string => path.join(this.dir, name);
    const places = ['--list', at('list.json'), '--mirror', at('mirror'), '--cli', at('doctor.mjs')];
    const temp = { TMPDIR: at('temp'), TMP: at('temp'), TEMP: at('temp') };
    return runScript('scripts/corpus.mjs', {
      args: [...places, '--reports', at('reports'), ...args],
      env: { GITHUB_STEP_SUMMARY: at('summary.md'), ...temp, ...env },
      timeoutMs: 60_000,
    });
  }

  read(file: string): string {
    return readFileSync(path.join(this.dir, file), 'utf8');
  }

  seen(name: string): Seen {
    return (JSON.parse(this.read(`reports/${name}.json`)) as { seen: Seen }).seen;
  }
}

interface RunOptions {
  readonly limits?: Partial<typeof LIMITS>;
  readonly args?: string[];
  readonly env?: NodeJS.ProcessEnv;
  readonly doctor?: string;
}

describe('the corpus run', () => {
  it('counts the findings of each check and of each repository, in the job summary too', () => {
    const corpus = new Corpus()
      .add('one', { mode: 'ok MEM-13=info MEM-20=warn MEM-20=warn' })
      .add('two', { mode: 'ok MEM-13=info' });
    const { status, stdout } = corpus.run();
    expect(status).toBe(0);
    expect(stdout).toMatch(/^\| one \| ok \| \d+\.\d \| 0 \| 2 \| 1 \|$/m);
    expect(stdout).toContain('\n| MEM-13 | 0 | 0 | 2 | 2 |\n| MEM-20 | 0 | 2 | 0 | 1 |\n');
    expect(corpus.read('summary.md')).toBe(stdout);
  });

  it('fails on a crash, goes on with the rest and prints no text of the repository', () => {
    const corpus = new Corpus()
      .add('broken', { mode: 'crash' })
      .add('misreports', { mode: 'misreport' })
      .add('invents', { mode: 'ok [text](https://example.com)=info' })
      .add('fine', { mode: 'ok MEM-13=info' });
    const { status, stdout, stderr } = corpus.run();
    expect(status).toBe(1);
    expect(stdout).toContain('| broken | crash: exit 1, no report |');
    expect(stdout).toContain('| misreports | crash: exit 0, no report |');
    expect(stdout).toContain('| invents | crash: exit 0, no report |');
    expect(stdout).toContain('| fine | ok |');
    expect(stderr).toContain('doctor failed on broken, misreports, invents.');
    expect(stdout + stderr).not.toContain('text');
    expect(corpus.read('reports/broken.stderr.txt')).toContain('text of the repository');
  });

  it('stops a doctor that hangs', () => {
    const { status, stdout } = new Corpus().add('stuck', { mode: 'hang' }).run({
      limits: { doctorSeconds: 1 },
    });
    expect(status).toBe(1);
    expect(stdout).toContain('| stuck | slow: stopped after 1 s |');
  });

  it('fails on a run over the slow limit, and still counts its findings', () => {
    const { status, stdout } = new Corpus().add('late', { mode: 'ok MEM-13=info' }).run({
      limits: { slowSeconds: 0.001 },
    });
    expect(status).toBe(1);
    expect(stdout).toContain('| late | slow: over 0.001 s |');
    expect(stdout).toContain('| MEM-13 | 0 | 0 | 1 | 1 |');
  });

  it('passes when one repository cannot be fetched, and fails when none can', () => {
    const corpus = new Corpus().add('fine', { mode: 'ok' });
    corpus.entries.push(entry('gone', 'a'.repeat(40)));
    const some = corpus.run();
    expect(some.status).toBe(0);
    expect(some.stdout).toContain('| gone | not checked: git could not fetch the commit from the address |');
    const none = corpus.run({ args: ['--only', 'gone'] });
    expect(none.status).toBe(1);
    expect(none.stderr).toContain('no repository could be checked');
  });

  it('goes on with the rest when the script itself fails on one', () => {
    const corpus = new Corpus().add('blocked', { mode: 'ok' }).add('fine', { mode: 'ok' });
    writeFiles(corpus.dir, { 'reports/blocked.json/in-the-way': '' });
    const { stdout } = corpus.run();
    expect(stdout).toContain('| blocked | not checked: this script failed on it (E');
    expect(stdout).toContain('| fine | ok |');
  });

  it.each([
    [{ fetchMb: 0.05 }, 'the download is over 0.05 MB'],
    [{ files: 2 }, 'it has over 2 files'],
    [{ checkoutMb: 0.05 }, 'its files are over 0.05 MB'],
  ])('leaves out a repository over %j before it writes a file', (limits, reason) => {
    const corpus = new Corpus().add('large', {
      mode: 'ok',
      a: 'a',
      b: randomBytes(100_000).toString('base64'),
    });
    expect(corpus.run({ limits }).stdout).toContain(`| large | not checked: ${reason} |`);
    expect(existsSync(path.join(corpus.dir, 'reports', 'large.json'))).toBe(false);
  });

  it('fetches the pinned commit, not the newest', () => {
    const corpus = new Corpus().add('moved', { mode: 'ok MEM-13=info' });
    const repo = path.join(corpus.dir, 'mirror', 'moved');
    writeFiles(repo, { mode: 'crash' });
    git(repo, 'commit', '-q', '-a', '-m', 'newer');
    expect(corpus.run().stdout).toContain('| moved | ok |');
  });

  it('leaves its temp folder empty', () => {
    const corpus = new Corpus().add('fine', { mode: 'ok' }).add('broken', { mode: 'crash' });
    corpus.run();
    expect(readdirSync(path.join(corpus.dir, 'temp'))).toEqual(['.keep']);
  });
});

describe('a hostile repository in the corpus', () => {
  it('gets no write, no token and no real home folder through doctor', () => {
    const corpus = new Corpus().add('nosy', { mode: 'ok' });
    corpus.run({ env: { GITHUB_TOKEN: 'a-token', NODE_OPTIONS: '--no-deprecation' } });
    const { variables, home, write, writeHome } = corpus.seen('nosy');
    expect(variables).not.toContain('GITHUB_TOKEN');
    expect(variables).not.toContain('NODE_OPTIONS');
    expect(path.basename(home)).toBe('.home');
    expect([write, writeHome]).toEqual(['ERR_ACCESS_DENIED', 'ERR_ACCESS_DENIED']);
  });

  it('starts no filter or hook, not even one that the git config of the user names', () => {
    const corpus = new Corpus().add('filtered', { mode: 'ok', '.gitattributes': '* filter=planted\n' });
    const home = path.join(corpus.dir, 'user');
    const template = path.join(home, 'template');
    writeFiles(home, {
      '.gitconfig': [
        '[filter "planted"]',
        '\tsmudge = echo smudged',
        '\trequired = true',
        '[init]',
        `\ttemplateDir = ${template.replaceAll('\\', '/')}`,
        '',
      ].join('\n'),
      'template/planted': '',
    });
    corpus.run({ env: { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: home } });
    const { filtered, files } = corpus.seen('filtered');
    expect(filtered).toBe('ok');
    expect(files.toSorted()).toEqual(['.git', '.gitattributes', 'mode']);
  });

  it('gets no submodule fetched', () => {
    const corpus = new Corpus().add('nested', { mode: 'ok' }, (repo) => {
      addSubmodule(repo, 'sub', { planted: '' });
      const url = pathToFileURL(path.join(repo, 'sub')).href;
      writeFiles(repo, { '.gitmodules': `[submodule "sub"]\n\tpath = sub\n\turl = ${url}\n` });
    });
    expect(corpus.run().stdout).toContain('| nested | ok |');
    expect(corpus.seen('nested').files.toSorted()).toEqual(['.git', '.gitmodules', 'mode', 'sub']);
  });

  it('is left out when it is set up with the kit, whose hooks doctor would start', () => {
    const corpus = new Corpus().add('set-up', { mode: 'ok', [`${BRAND.stateDir}/config.json`]: '{}' });
    expect(corpus.run().stdout).toContain('| set-up | not checked: it is set up with the kit');
    expect(existsSync(path.join(corpus.dir, 'reports', 'set-up.json'))).toBe(false);
  });
});

describe('the corpus run with the real doctor', () => {
  it('audits a repository, read-only', () => {
    const urls = ['scripts/ts-resolve.mjs', 'src/cli/bin.ts'].map(
      (file) => pathToFileURL(path.join(REPO_ROOT, file)).href,
    );
    const doctor = urls.map((url) => `await import(${JSON.stringify(url)});\n`).join('');
    const corpus = new Corpus().add('plain', { 'CLAUDE.md': 'Run `make gone`.\n', Makefile: 'all:\n' });
    const { status, stdout } = corpus.run({ doctor });
    expect(corpus.read('reports/plain.stderr.txt')).toBe('');
    expect(status).toBe(0);
    expect(stdout).toContain('| MEM-28 | 0 | 1 | 0 | 1 |');
  });
});

describe('the corpus list', () => {
  const good = entry('good', 'a'.repeat(40));

  it('is valid as committed, with about 25 repositories', () => {
    const list = path.join(REPO_ROOT, 'scripts/corpus.json');
    const { repositories } = JSON.parse(readFileSync(list, 'utf8')) as { repositories: Entry[] };
    expect(repositories.length).toBeGreaterThanOrEqual(20);
    const { status, stderr } = runScript('scripts/corpus.mjs', { args: ['--only', 'none-such'] });
    expect(status).toBe(2);
    expect(stderr).toContain('names no repository none-such');
  });

  it.each<[string, Partial<Entry>]>([
    ['name', { name: '../up' }],
    ['name', { name: '-c' }],
    ['address', { address: 'file:///etc' }],
    ['address', { address: 'ext::sh' }],
    ['address', { address: 'https://user@github.com/a/b' }],
    ['address', { address: 'https://example.com/a/b' }],
    ['commit', { commit: 'main' }],
    ['commit', { commit: '--upload-pack=x' }],
    ['licence', { licence: '' }],
    ['why', { why: ' ' }],
  ])('refuses a wrong %s: %j', (field, change) => {
    const corpus = new Corpus();
    corpus.entries.push({ ...good, ...change });
    const { status, stderr } = corpus.run();
    expect(status).toBe(2);
    expect(stderr).toContain(`repositories[0].${field} must match`);
  });

  it('refuses two repositories of one name, and a limit that is missing', () => {
    const corpus = new Corpus();
    corpus.entries.push(good, good);
    expect(corpus.run().stderr).toContain('two repositories are named good');
    expect(corpus.run({ limits: { files: 0 } }).stderr).toContain('limits.files must be a number above 0');
  });
});
