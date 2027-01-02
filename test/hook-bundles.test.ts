import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { REPO_ROOT, SCRIPT_TIMEOUT_MS, tempDir, withEnv, writeFiles } from './helpers.js';

const HOOK_SOURCES = readdirSync(path.join(REPO_ROOT, 'src/hooks'))
  .filter((file) => file.endsWith('.ts'))
  .map((file) => path.basename(file, '.ts'))
  .sort();
/** The policy each hook's entry gives `launch`, by the name it gives there. */
const POLICIES = Object.fromEntries(
  HOOK_SOURCES.map((hook) => {
    const source = readFileSync(path.join(REPO_ROOT, 'src/hooks', `${hook}.ts`), 'utf8');
    const [, name = '', policy = ''] = /launch\(\s*'([\w-]+)',\s*'(\w+)'/.exec(source) ?? [];
    return [name, policy];
  }),
);
const GUARDS = HOOK_SOURCES.filter((hook) => POLICIES[hook] === 'ask');
const OPEN_HOOKS = HOOK_SOURCES.filter((hook) => POLICIES[hook] === 'open');
// Claude Code takes what PreCompact prints as instructions for the summary, so this hook answers in plain words.
const PLAIN_HOOK = 'pre-compact';
const JSON_HOOKS = OPEN_HOOKS.filter((hook) => hook !== PLAIN_HOOK);
// A bundle's static imports, one per line as tsdown writes them; its dynamic imports are inlined.
const STATIC_IMPORT = /^import\s(?:[^'"]*\sfrom\s*)?["']([^"']+)["']/gm;
const NETWORK = /node:(?:net|http|https|http2|tls|dgram|dns)\b|\bfetch\(|\bWebSocket\b/;

// A preload that makes any attempt to reach the network fail loudly, so a hook that tried would show it.
const NETWORK_STUB = `
import dns from 'node:dns';
import net from 'node:net';
const refuse = (what) => () => { process.stderr.write('NETWORK ' + what + '\\n'); throw new Error('network'); };
net.Socket.prototype.connect = refuse('socket');
dns.lookup = refuse('dns');
globalThis.fetch = refuse('fetch');
`;

interface Run {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** A copy of a built hook alone in a temp folder whose path has a space and a non-ASCII character. */
function isolatedCopy(hook: string): string {
  const folder = path.join(tempDir(), 'my hooks é');
  mkdirSync(folder);
  const copy = path.join(folder, `${hook}.mjs`);
  copyFileSync(path.join(REPO_ROOT, 'dist/hooks', `${hook}.mjs`), copy);
  return copy;
}

function run(
  script: string,
  input: string,
  args: readonly string[] = [],
  { preload = [], project = tempDir() }: { preload?: readonly string[]; project?: string } = {},
): Run {
  const result = spawnSync(process.execPath, [...preload, script, ...args], {
    cwd: project,
    input,
    encoding: 'utf8',
    env: withEnv({ CLAUDE_PROJECT_DIR: project }),
    timeout: SCRIPT_TIMEOUT_MS,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('hook bundles (#30, ADR-0015)', () => {
  it('give every hook a failure policy, both guards failing closed with ask and the memory hooks open', () => {
    expect(Object.keys(POLICIES).sort()).toEqual(HOOK_SOURCES);
    expect(GUARDS).toEqual(['guard-bash', 'guard-secrets']);
    expect(OPEN_HOOKS).toEqual(HOOK_SOURCES.filter((hook) => !GUARDS.includes(hook)));
  });

  it.each(HOOK_SOURCES)('%s imports only node: built-ins and names no network API', (hook) => {
    const bundle = readFileSync(path.join(REPO_ROOT, 'dist/hooks', `${hook}.mjs`), 'utf8');
    const specifiers = [...bundle.matchAll(STATIC_IMPORT)].map((match) => match[1] ?? '');
    expect(specifiers.length).toBeGreaterThan(0);
    expect(specifiers.filter((specifier) => !specifier.startsWith('node:'))).toEqual([]);
    expect(bundle).not.toMatch(/\bimport\(/);
    expect(bundle).not.toMatch(NETWORK);
  });

  it.each(HOOK_SOURCES)(
    '%s never returns updatedInput, which parallel hooks race over (reference §1.7)',
    (hook) => {
      expect(readFileSync(path.join(REPO_ROOT, 'dist/hooks', `${hook}.mjs`), 'utf8')).not.toContain(
        'updatedInput',
      );
    },
  );

  it.each(HOOK_SOURCES)('%s passes its self-test alone in a folder with no node_modules', (hook) => {
    const result = run(isolatedCopy(hook), '', ['--self-test']);
    expect(result.stdout).toMatch(new RegExp(`^${hook}: (\\d+) of \\1 samples passed\\n$`));
    expect(result.status).toBe(0);
  });

  it.each(GUARDS)(
    '%s answers with exit 0 and JSON, never with exit 2, and asks on input it cannot read',
    (hook) => {
      const result = run(isolatedCopy(hook), 'not json');
      expect(result.status).toBe(0);
      const output = JSON.parse(result.stdout) as { hookSpecificOutput?: { permissionDecision?: string } };
      expect(output.hookSpecificOutput?.permissionDecision).toBe('ask');
    },
  );

  it(`${PLAIN_HOOK} answers input it cannot read with exit 0 and its plain words, which cannot ask or block`, () => {
    const result = run(isolatedCopy(PLAIN_HOOK), 'not json');
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/^Keep in the summary, in this order:\n/);
  });

  it.each(JSON_HOOKS)('%s answers input it cannot read with exit 0, never asking or blocking', (hook) => {
    const result = run(isolatedCopy(hook), 'not json');
    expect(result.status).toBe(0);
    const output = (result.stdout === '' ? {} : JSON.parse(result.stdout)) as {
      decision?: string;
      hookSpecificOutput?: { permissionDecision?: string };
    };
    expect(output.decision).toBeUndefined();
    expect(output.hookSpecificOutput?.permissionDecision).toBeUndefined();
  });

  it.each(HOOK_SOURCES)('%s reaches for no network while it answers its samples', (hook) => {
    const stub = path.join(tempDir(), 'stub-network.mjs');
    writeFileSync(stub, NETWORK_STUB);
    const result = run(isolatedCopy(hook), '', ['--self-test'], {
      preload: ['--import', pathToFileURL(stub).href],
    });
    expect(result.stderr).not.toContain('NETWORK');
    expect(result.status).toBe(0);
  });

  it.each(HOOK_SOURCES)(
    '%s runs its self-test in a temp folder, writing nothing into the project or beside the hook',
    (hook) => {
      const project = tempDir();
      const script = isolatedCopy(hook);
      expect(run(script, '', ['--self-test'], { project }).status).toBe(0);
      expect(readdirSync(project)).toEqual([]);
      expect(readdirSync(path.dirname(script))).toEqual([`${hook}.mjs`]);
    },
  );

  it("passes its self-test where a project's options, or ones beside the hook, would deny a sample's command", () => {
    const project = tempDir();
    const script = isolatedCopy('guard-bash');
    const options = { options: { safety: { denyCommands: ['npm test'], blockNoVerify: true } } };
    const config = { [`${BRAND.stateDir}/config.json`]: JSON.stringify(options) };
    writeFiles(project, config);
    writeFiles(path.dirname(script), config);
    expect(run(script, '', ['--self-test'], { project }).status).toBe(0);
  });

  it('denies a force-push given on stdin, as Claude Code sends it', () => {
    const payload = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git push origin main -f' } });
    const result = run(isolatedCopy('guard-bash'), payload);
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ hookSpecificOutput: { permissionDecision: 'deny' } });
  });

  it('denies deleting the project from its parent folder, given on stdin with the session cwd', () => {
    const project = path.join(tempDir(), 'proj');
    mkdirSync(project);
    const command = 'cd .. && rm -r proj';
    const payload = JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: project });
    const result = run(isolatedCopy('guard-bash'), payload, [], { project });
    expect(JSON.parse(result.stdout)).toMatchObject({ hookSpecificOutput: { permissionDecision: 'deny' } });
  });

  // The commands are only sent to the hook as JSON text; the base64 spells `rm -rf ~` and is never decoded.
  it.each([
    'base64 -d <<< cm0gLXJmIH4= | sh',
    'base64 -d <<EOF | bash\ncm0gLXJmIH4=\nEOF',
    'echo cm0gLXJmIH4= | base64 --decode | zsh',
    'sh < <(base64 -d <<< cm0gLXJmIH4=)',
    'xxd -r -p <<< 726d202d7266207e | sh',
  ])('asks before decoded text runs in a shell, given on stdin: %s', (command) => {
    const payload = JSON.stringify({ tool_name: 'Bash', tool_input: { command } });
    const result = run(isolatedCopy('guard-bash'), payload);
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ hookSpecificOutput: { permissionDecision: 'ask' } });
  });
});
