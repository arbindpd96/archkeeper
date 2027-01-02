import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { build } from 'tsdown';
import { describe, expect, it } from 'vitest';
import { hookBuilds } from '../tsdown.config.mjs';
import { REPO_ROOT, tempDir, writeFiles } from './helpers.js';

const LAUNCH = JSON.stringify(path.join(REPO_ROOT, 'src/hooks/runtime/launch.ts'));
const ENTRY = `
import { ask, launch } from ${LAUNCH};
import { loads } from './shared.mjs';
loads.push('entry');
process.exitCode = await launch('guard-bash', ask, async () => (await import('./guard.mjs')).hook);
`;
const SHARED = "export const loads = ['shared'];\n";
const GUARD = `
import { loads } from './shared.mjs';
import { rule } from './rule.mjs';
const answer = () => ({ kind: 'answer', output: { systemMessage: [...loads, rule].join(' ') } });
export const hook = { answer, samples: [] };
`;

/** Builds a small hook as guard-bash is built, and returns the path of its bundle. */
async function builtHook(files: Record<string, string>): Promise<string> {
  const root = tempDir();
  writeFiles(root, { 'guard-bash.mjs': ENTRY, 'shared.mjs': SHARED, 'guard.mjs': GUARD, ...files });
  const config = hookBuilds.find(({ entry }) => JSON.stringify(entry).includes('guard-bash.ts'));
  expect(config).toBeDefined();
  const entry = { hook: path.join(root, 'guard-bash.mjs') };
  const outDir = path.join(root, 'dist');
  await build({ ...config, entry, outDir, cwd: REPO_ROOT, clean: false, config: false, logLevel: 'silent' });
  return path.join(outDir, 'hook.mjs');
}

function answerOf(hook: string): {
  systemMessage?: string;
  hookSpecificOutput?: { permissionDecision?: string };
} {
  const run = spawnSync(process.execPath, [hook], { input: '{"tool_name":"Bash"}', encoding: 'utf8' });
  expect(run.status).toBe(0);
  return JSON.parse(run.stdout) as ReturnType<typeof answerOf>;
}

describe('the one module behind the dynamic import of guard-bash', () => {
  it('shares what the entry loaded at once, and loads it only once', async () => {
    const hook = await builtHook({ 'rule.mjs': "export const rule = 'rule';\n" });
    expect(answerOf(hook).systemMessage).toBe('shared entry rule');
    expect(readFileSync(hook, 'utf8').match(/\['shared'\]|\["shared"\]/g)).toHaveLength(1);
  });

  it('still loads inside the import, so the guard asks when a rule throws while it loads', async () => {
    const hook = await builtHook({
      'rule.mjs': "export const rule = JSON.parse('broken rule');\n",
    });
    expect(answerOf(hook).hookSpecificOutput?.permissionDecision).toBe('ask');
  });

  it.each([
    ['a path', JSON.stringify(path.join(REPO_ROOT, 'node_modules/yaml/dist/index.js'))],
    ['its name', "'yaml'"],
  ])('refuses a package that a rule imports by %s', async (_how, yaml) => {
    const rule = `import { parse } from ${yaml};\nexport const rule = parse('a');\n`;
    await expect(builtHook({ 'rule.mjs': rule })).rejects.toThrow(/a hook bundles and imports no package/);
  });

  it.each([
    ['a second one in the entry', { 'guard-bash.mjs': `${ENTRY}await import('./rule.mjs');\n` }],
    [
      'one in a file below it',
      { 'shared.mjs': `${SHARED}export const late = () => import('./rule.mjs');\n` },
    ],
    ['one in a rule', { 'rule.mjs': "export const rule = () => import('./shared.mjs');\n" }],
  ])('refuses %s', async (_what, files) => {
    const hook = builtHook({ 'rule.mjs': "export const rule = 'rule';\n", ...files });
    await expect(hook).rejects.toThrow(/a hook has one import\(\), in its entry/);
  });

  it.each([
    ['guard-bash', 'guard', 'service_rules'],
    ['session-start', 'session_start', 'markdown'],
  ])('leaves one wrapper for all that the real %s loads late', (hook, late, inside) => {
    const bundle = readFileSync(path.join(REPO_ROOT, `dist/hooks/${hook}.mjs`), 'utf8');
    const wrapped = [...bundle.matchAll(/^var init_(\w+) = /gm)].map((match) => match[1]);
    expect(wrapped).toContain(late);
    expect(wrapped).not.toContain(inside);
    expect(wrapped.length).toBeLessThan(10);
  });
});
