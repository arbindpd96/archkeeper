import { readFileSync } from 'node:fs';
import path from 'node:path';
import { git, runScript, tempDir, writeFiles, type RunResult } from './helpers.js';

const LIMITS = {
  fetchMb: 5,
  fetchSeconds: 60,
  files: 100,
  checkoutMb: 5,
  doctorSeconds: 60,
  targetSeconds: 60,
  slowSeconds: 60,
  unchecked: 1,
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

/** One repository of the list. */
export interface Entry {
  readonly name: string;
  readonly address: string;
  readonly commit: string;
  readonly licence: string;
  readonly why: string;
}

/** A list entry for a repository of this name. */
export const entry = (name: string, commit: string): Entry => ({
  name,
  address: `https://github.com/example/${name}`,
  commit,
  licence: 'MIT',
  why: 'a stand-in',
});

/** A folder of stand-in repositories, which the script fetches from instead of from GitHub. */
export class Corpus {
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
