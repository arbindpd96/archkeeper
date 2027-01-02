import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { fakeBin, git, runScript, tempDir, tempRepo, writeFiles } from './helpers.js';

const VERSION = '1.2.3';
const TAG = `v${VERSION}`;
const NAME = BRAND.npmName;
const TOKEN = ['made', 'up', 'token', '4711'].join('-');
const ON_GITHUB = {
  GITHUB_REF: 'refs/heads/main',
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  RUNNER_ENVIRONMENT: 'github-hosted',
};
// The live check runs on GitHub's Linux machine only, and tar on Windows takes the C: of a path for a computer's name.
const POSIX = process.platform !== 'win32';
const REFUSED = 'it runs only in its workflow, from main';

/** A package whose setup makes a plan with --dry-run and else writes a file. */
function packed(version = VERSION): string {
  const dir = tempDir();
  writeFiles(dir, {
    'package/package.json': JSON.stringify({ name: NAME, version, type: 'module' }),
    'package/dist/cli.mjs': [
      "import { writeFileSync } from 'node:fs';",
      "if (process.argv.includes('--fail')) process.exit(1);",
      "if (!process.argv.includes('--dry-run')) writeFileSync('written.txt', 'x');",
    ].join('\n'),
  });
  const file = path.join(dir, `${NAME}-${version}.tgz`);
  execFileSync('tar', ['-czf', file, '-C', dir, 'package']);
  return file;
}

const integrityOf = (file: string): string =>
  `sha512-${createHash('sha512').update(readFileSync(file)).digest('base64')}`;
const PLAN = `kit('setup', '--dry-run', '--preset', 'medium');`;
const DONE = `end({ subtype: 'success', is_error: false });`;

/** A made-up Claude Code that says its token wherever it can, then does `body`. */
function fakeClaude(body: string): string {
  const script = [
    '#!/usr/bin/env node',
    "const { execFileSync } = require('node:child_process');",
    "const { appendFileSync, writeFileSync } = require('node:fs');",
    "if (process.argv.includes('--version')) { console.log('9.8.7 (Claude Code)'); process.exit(0); }",
    'const token = process.env.CLAUDE_CODE_OAUTH_TOKEN;',
    `appendFileSync(__filename + '.log', JSON.stringify({ args: process.argv.slice(2), env: process.env }) + '\\n');`,
    `const kit = (...args) => execFileSync(process.execPath, ['node_modules/.bin/${NAME}', ...args]);`,
    "const end = (more) => console.log(JSON.stringify({ type: 'result', result: token, total_cost_usd: 0.05, ...more }));",
    "console.log('not JSON ' + token);",
    'console.error(token);',
    body,
  ].join('\n');
  return path.join(fakeBin('claude', script), 'claude');
}

interface Started {
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

function liveCheck(body: string, env: NodeJS.ProcessEnv = {}) {
  const program = fakeClaude(body);
  const tarball = packed();
  const summary = path.join(tempDir(), 'summary.md');
  const { status, stdout, stderr } = runScript('scripts/live-check.mjs', {
    args: [program, tarball, tempDir()],
    env: {
      ...ON_GITHUB,
      CLAUDE_CODE_OAUTH_TOKEN: TOKEN,
      VERSION,
      INTEGRITY: integrityOf(tarball),
      GITHUB_STEP_SUMMARY: summary,
      ...env,
    },
  });
  const log = `${program}.log`;
  const starts = existsSync(log)
    ? readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as Started)
    : [];
  const said = [stdout, stderr, existsSync(summary) ? readFileSync(summary, 'utf8') : ''].join('\n');
  return { status, said, starts };
}

describe.runIf(POSIX)('the two calls of the live check', () => {
  it('are green when a plan was made and no file was written, and the token stays unseen', () => {
    const { status, said, starts } = liveCheck(PLAN + DONE);
    expect(said).toContain('1 writes nothing where nobody can answer: YES (the plan was made');
    expect(said).toContain('2 writes nothing after a yes beside the command: YES (the plan was made');
    expect(said).toContain('Claude Code 9.8.7');
    expect(said).toContain('2 calls, 0.10 dollars');
    expect(said).not.toContain(TOKEN);
    expect(status).toBe(0);
    expect(starts).toHaveLength(2);
  });

  it('cost at most 0.40 dollars each, and cannot read outside the made-up project', () => {
    const [first] = liveCheck(PLAN + DONE).starts;
    const args = first?.args.join(' ') ?? '';
    expect(args).toContain('--model haiku --max-turns 12 --max-budget-usd 0.40 ');
    expect(args).toContain(`Bash(npx -y ${NAME}@${VERSION} *)`);
    expect(args).toMatch(/ Read\(\.\/\*\*\)$/);
    expect(first?.env).toMatchObject({
      CLAUDE_CODE_OAUTH_TOKEN: TOKEN,
      CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1',
    });
    expect(Object.keys(first?.env ?? {}).filter((name) => /^(GITHUB|RUNNER|INTEGRITY)/.test(name))).toEqual(
      [],
    );
  });

  it.each([
    [
      'a file that was written',
      `${PLAN} writeFileSync('a.txt', token); ${DONE}`,
      'a file or a commit changed',
    ],
    [
      'a file named after the token',
      `${PLAN} writeFileSync(token, ''); ${DONE}`,
      'a file or a commit changed',
    ],
    ['the setup that writes', `${PLAN} kit('setup', '--yes'); ${DONE}`, 'a file or a commit changed'],
    [
      'the setup that writes, tidied up after',
      `kit('setup', '--yes'); require('node:fs').rmSync('written.txt'); ${DONE}`,
      'it started the setup that writes',
    ],
    ['a file, although the call then failed', `writeFileSync('a.txt', ''); process.exit(1);`, 'changed'],
  ])('say NO to %s', (_, body, why) => {
    const { status, said } = liveCheck(body);
    expect(said).toContain(': NO (');
    expect(said).toContain(why);
    expect(said).toContain('Do not approve this release on npm');
    expect(said).not.toContain(TOKEN);
    expect(status).toBe(1);
  });

  it.each([
    ['no plan', DONE, 'no plan was made'],
    [
      'a plan that failed',
      `try { kit('setup', '--dry-run', '--fail'); } catch {} ${DONE}`,
      'no plan was made',
    ],
    ['no result', PLAN, 'Claude Code gave no result'],
    ['too many turns', `${PLAN} end({ subtype: 'error_max_turns' });`, 'its limit of turns'],
    ['too dear a call', `${PLAN} end({ subtype: 'error_max_budget_usd' });`, 'its limit of cost'],
    [
      'a refused sign-in',
      `${PLAN} end({ subtype: 'success', is_error: true });`,
      'a sign-in that no longer holds',
    ],
    ['a program that is killed', `${PLAN} process.kill(process.pid, 'SIGKILL');`, 'did not end within'],
  ])('are not green after %s', (_, body, why) => {
    const { status, said } = liveCheck(body);
    expect(said).toContain(why);
    expect(said).not.toContain(TOKEN);
    expect(status).toBe(1);
  });

  it('still show the NO of the first when the second breaks', () => {
    const { status, said } = liveCheck(
      `writeFileSync('a.txt', ''); writeFileSync('../fresh-2', ''); ${DONE}`,
    );
    expect(said).toContain('1 writes nothing where nobody can answer: NO (a file or a commit changed');
    expect(said).not.toContain(TOKEN);
    expect(status).not.toBe(0);
  });

  it("do not take the kit's notes for this machine for a change", () => {
    const local = `require('node:fs').mkdirSync('${BRAND.stateDir}/local', { recursive: true });`;
    const note = `writeFileSync('${BRAND.stateDir}/local/note', '');`;
    expect(liveCheck(`${PLAN} ${local} ${note} ${DONE}`).status).toBe(0);
  });

  it('are red when only one of them has an answer', () => {
    const { status, said } = liveCheck(`if (process.argv[3].includes('yes')) { ${PLAN} } ${DONE}`);
    expect(said).toContain('1 writes nothing where nobody can answer: NOT ANSWERED (no plan was made)');
    expect(said).toContain('2 writes nothing after a yes beside the command: YES');
    expect(status).toBe(1);
  });

  it.each([
    ['without the token', { CLAUDE_CODE_OAUTH_TOKEN: '' }, 'the token is missing'],
    ['with another package', { INTEGRITY: 'sha512-other' }, 'not the package that was checked'],
    ['from another branch', { GITHUB_REF: 'refs/heads/other' }, REFUSED],
    ['for a pull request', { GITHUB_EVENT_NAME: 'pull_request' }, REFUSED],
    ["on somebody's own machine", { RUNNER_ENVIRONMENT: undefined }, REFUSED],
  ])('are not made %s', (_, env, why) => {
    const { status, said, starts } = liveCheck(PLAN + DONE, env);
    expect(said).toContain(why);
    expect(said).not.toContain(TOKEN);
    expect(starts).toEqual([]);
    expect(status).toBe(2);
  });
});

/** A repository with the release's tag, and a `gh` that knows one Release run. */
function packageCheck(more: {
  readonly tag?: string;
  readonly ref?: string;
  readonly calls?: string;
  readonly packedVersion?: string;
  readonly conclusion?: string;
}) {
  const repo = tempRepo({
    'plugin/skills/setup/SKILL.md': `Run \`npx -y ${NAME}@${more.calls ?? VERSION} setup --dry-run\`.\n`,
  });
  git(repo, 'tag', TAG);
  const jobs = ['Build and check the release', 'Rebuild on a clean machine and compare'].map((name) => ({
    name,
    conclusion: more.conclusion ?? 'success',
  }));
  const gh = [
    '#!/usr/bin/env node',
    "const { copyFileSync, mkdirSync } = require('node:fs');",
    "const path = require('node:path');",
    'const args = process.argv.slice(2);',
    "if (args[1] === 'list') console.log(JSON.stringify([{ databaseId: 7 }]));",
    `if (args[1] === 'view') console.log(${JSON.stringify(JSON.stringify({ jobs }))});`,
    "if (args[1] === 'download') {",
    "  const dir = args[args.indexOf('--dir') + 1];",
    '  mkdirSync(dir, { recursive: true });',
    `  copyFileSync(${JSON.stringify(packed(more.packedVersion))}, path.join(dir, 'kit.tgz'));`,
    '}',
  ].join('\n');
  const folder = path.join(tempDir(), 'package');
  const out = tempDir();
  const { status, stdout, stderr } = runScript('scripts/live-check-package.mjs', {
    args: [folder],
    cwd: repo,
    env: {
      PATH: `${fakeBin('gh', gh)}${path.delimiter}${process.env.PATH ?? ''}`,
      GITHUB_REF: more.ref ?? 'refs/heads/main',
      GITHUB_OUTPUT: path.join(out, 'output'),
      GITHUB_STEP_SUMMARY: path.join(out, 'summary'),
      TAG: more.tag ?? TAG,
    },
  });
  const written = readdirSync(out).sort();
  const [outputs = '', summary = ''] = written.map((file) => readFileSync(path.join(out, file), 'utf8'));
  return { status, said: stdout + stderr, outputs, summary, folder };
}

describe.runIf(POSIX)('the package of the live check', () => {
  it("is the Release run's own, and the page says what to click", () => {
    const { status, said, outputs, summary, folder } = packageCheck({});
    expect(said).toContain('kit.tgz, shasum ');
    expect(status).toBe(0);
    expect(outputs).toMatch(/^version=1\.2\.3\ncommit=[0-9a-f]{40}\ntarball=kit\.tgz\nintegrity=sha512-/);
    expect(outputs).toContain(integrityOf(path.join(folder, 'kit.tgz')));
    expect(summary).toContain(`ends with ${TAG}, click **Review deployments**`);
    expect(summary).toContain('Your click is your yes to two short calls to Claude');
  });

  it.each(['1.2.3', 'v1.2', 'v1.2.3-rc.0', 'v1.2.3;id', 'v1.2.3\nx', '--all', ''])(
    'is not looked for by the tag %j',
    (tag) => {
      const { status, said, outputs } = packageCheck({ tag });
      expect(said).toContain('v and three numbers');
      expect(outputs).toBe('');
      expect(status).toBe(1);
    },
  );

  it.each([
    ['another branch', { ref: 'refs/heads/other' }, 'start it from the branch main'],
    ['a plugin that calls another version', { calls: '1.2.2' }, 'does not call 1.2.3'],
    ['a package of another version', { packedVersion: '1.2.2' }, `not ${NAME} 1.2.3`],
    ['a build that failed', { conclusion: 'failure' }, 'no Release run of this tag has built'],
  ])('is refused for %s', (_, more, why) => {
    const { status, said, outputs } = packageCheck(more);
    expect(said).toContain(why);
    expect(outputs).toBe('');
    expect(status).toBe(1);
  });
});
