import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runScript, tempDir, writeFiles, type RunResult } from './helpers.js';

const BIN = [
  '#!/usr/bin/env node',
  "process.stdout.write(process.argv.includes('--version') ? '1.0.0\\n' : 'Usage: fixture-kit\\n');",
  '',
].join('\n');

const BUDGETS = {
  tarball: { maxBytes: 300_000 },
  runtimeDependencies: { max: 0 },
  hookBundle: { maxBytes: 100 },
};

function fixture(manifest: Record<string, unknown> = {}, files: Record<string, string> = {}): string {
  const root = tempDir();
  writeFiles(root, {
    'package.json': JSON.stringify({
      name: 'fixture-kit',
      version: '1.0.0',
      description: 'Fixture package.',
      type: 'module',
      bin: { 'fixture-kit': 'dist/cli.mjs' },
      files: ['dist'],
      ...manifest,
    }),
    'budgets.json': JSON.stringify(BUDGETS),
    'dist/cli.mjs': BIN,
    'scripts/package-files.txt': 'dist/cli.mjs\npackage.json\n',
    ...files,
  });
  return root;
}

function checkPackage(root: string, ...args: string[]): RunResult {
  return runScript('scripts/check-package.mjs', { args: [...args, root] });
}

describe('check-package', () => {
  it('passes a light package and writes the sizes to the job summary', () => {
    const summary = path.join(tempDir(), 'summary.md');
    const result = runScript('scripts/check-package.mjs', {
      args: [fixture()],
      env: { GITHUB_STEP_SUMMARY: summary },
    });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('| Runtime dependencies | 0 | 0 |');
    expect(readFileSync(summary, 'utf8')).toContain('### Package size');
  });

  it('still finds npm, beside Node.js or on PATH, when npm did not launch it', () => {
    const result = runScript('scripts/check-package.mjs', { args: [fixture()], env: { npm_execpath: '' } });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('fails on a runtime dependency', () => {
    const result = checkPackage(fixture({ dependencies: { leftpad: '1.0.0' } }));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('runtime dependencies over budget: leftpad');
  });

  it('fails on an install script', () => {
    const result = checkPackage(fixture({ scripts: { postinstall: 'node setup.js' } }));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('remove postinstall');
  });

  it('allows the dev-only prepare script outside a release', () => {
    const result = checkPackage(fixture({ scripts: { prepare: 'husky' } }));
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('fails on prepare in the manifest a release publishes, and names the strip command', () => {
    const result = checkPackage(fixture({ scripts: { prepare: 'husky' } }), '--release');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('remove prepare (npm pkg delete scripts.prepare)');
  });

  it('fails a release whose package.json has publishConfig', () => {
    const manifest = { publishConfig: { registry: 'https://registry.example.com/' } };
    const result = checkPackage(fixture(manifest), '--release');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('publishConfig can override the registry');
  });

  it('fails a release with an .npmrc in the package root', () => {
    const files = { '.npmrc': 'registry=https://registry.example.com/\n' };
    const result = checkPackage(fixture({}, files), '--release');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('.npmrc in the package root can redirect the registry');
  });

  it('passes a release manifest once prepare is stripped', () => {
    const result = checkPackage(fixture({ scripts: { test: 'vitest run' } }), '--release');
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('fails when the published files differ from the snapshot, and --update accepts them', () => {
    const root = fixture({}, { 'dist/extra.mjs': 'export {};\n' });
    const result = checkPackage(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('+ dist/extra.mjs');
    const snapshot = path.join(root, 'scripts/package-files.txt');
    expect(checkPackage(root, '--update').status).toBe(0);
    const updated = readFileSync(snapshot, 'utf8');
    expect(updated).toBe('dist/cli.mjs\ndist/extra.mjs\npackage.json\n');
    expect(checkPackage(root, '--update').status).toBe(0);
    expect(readFileSync(snapshot, 'utf8')).toBe(updated);
    expect(checkPackage(root).status).toBe(0);
  });

  it('fails on a source map in the tarball, even one --update put in the snapshot', () => {
    const root = fixture({}, { 'dist/main.mjs.map': '{}\n' });
    checkPackage(root, '--update');
    const result = checkPackage(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('dist/main.mjs.map is a source map');
    expect(result.stderr).not.toContain('published files differ');
  });

  it('fails when the tarball is over its budget', () => {
    const budgets = JSON.stringify({ ...BUDGETS, tarball: { maxBytes: 10 } });
    const result = checkPackage(fixture({}, { 'budgets.json': budgets }));
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/tarball is \d+\.\d kB, over its budget/);
  });

  it('names every missing or invalid budget and cites ADR-0017', () => {
    const budgets = JSON.stringify({ tarball: { maxBytes: -1 }, runtimeDependencies: { max: 'none' } });
    const result = checkPackage(fixture({}, { 'budgets.json': budgets }));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'budgets.json needs a non-negative number for tarball.maxBytes, runtimeDependencies.max, hookBundle.maxBytes (ADR-0017)',
    );
  });

  it('asks for a build when dist/ is missing', () => {
    const root = fixture();
    rmSync(path.join(root, 'dist'), { recursive: true });
    const result = checkPackage(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('dist/ is missing. Run npm run build first.');
  });

  it('fails when the built bin prints a version other than package.json', () => {
    const stale =
      "#!/usr/bin/env node\nprocess.stdout.write(process.argv.includes('--version') ? '9.9.9\\n' : 'Usage:\\n');\n";
    const result = checkPackage(fixture({}, { 'dist/cli.mjs': stale }));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('bin --version printed "9.9.9", not 1.0.0');
  });

  it('fails when a chunk the bin imports statically imports a built-in before the version check', () => {
    const files = {
      'dist/cli.mjs': BIN.replace('\n', '\nimport { name } from "./shared.mjs";\n'),
      'dist/shared.mjs': 'import { styleText } from "node:util";\nexport const name = styleText;\n',
      'scripts/package-files.txt': 'dist/cli.mjs\ndist/shared.mjs\npackage.json\n',
    };
    const result = checkPackage(fixture({}, files));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('dist/shared.mjs imports node:util before the Node.js version check');
  });

  it.each([
    'import{styleText as t}from"node:util";export{t as name};',
    'const a=1;import*as t from"node:util";export{t as name};',
    'import t,{styleText as u}from"node:util";export{t as name,u};',
    'import"node:util";export const name=1;',
  ])('reads the static imports of a minified chunk: %s', (chunk) => {
    const files = {
      'dist/cli.mjs': `${BIN}import{name as e}from"./shared.mjs";const n=e;`,
      'dist/shared.mjs': chunk,
      'scripts/package-files.txt': 'dist/cli.mjs\ndist/shared.mjs\npackage.json\n',
    };
    const result = checkPackage(fixture({}, files));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('dist/shared.mjs imports node:util before the Node.js version check');
  });

  it('passes a minified bin that reaches its built-ins only through a dynamic import', () => {
    const files = {
      'dist/cli.mjs': `${BIN}const n=1;if(process.argv.includes('--never'))await import("./main.mjs");`,
      'dist/main.mjs': 'import{styleText as t}from"node:util";export{t as main};',
      'scripts/package-files.txt': 'dist/cli.mjs\ndist/main.mjs\npackage.json\n',
    };
    const result = checkPackage(fixture({}, files));
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('passes a bin that reaches its built-ins only through a dynamic import', () => {
    const files = {
      'dist/cli.mjs': `${BIN}if (process.argv.includes('--never')) await import("./main.mjs");\n`,
      'dist/main.mjs': 'import { styleText } from "node:util";\nexport const main = styleText;\n',
      'scripts/package-files.txt': 'dist/cli.mjs\ndist/main.mjs\npackage.json\n',
    };
    const result = checkPackage(fixture({}, files));
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('fails when a hook bundle is over its budget', () => {
    const hook = `export const padding = '${'x'.repeat(200)}';\n`;
    const snapshot = 'dist/cli.mjs\ndist/hooks/stop.mjs\npackage.json\n';
    const root = fixture({}, { 'dist/hooks/stop.mjs': hook, 'scripts/package-files.txt': snapshot });
    const result = checkPackage(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('dist/hooks/stop.mjs is 0.2 kB, over its budget');
  });

  it('holds a hook bundle to its own budget when budgets.json gives it one', () => {
    const hook = `export const padding = '${'x'.repeat(200)}';\n`;
    const snapshot = 'dist/cli.mjs\ndist/hooks/guard.mjs\ndist/hooks/stop.mjs\npackage.json\n';
    const budgets = JSON.stringify({ ...BUDGETS, hookBundle: { maxBytes: 100, overrides: { guard: 1000 } } });
    const files = {
      'dist/hooks/guard.mjs': hook,
      'dist/hooks/stop.mjs': hook,
      'scripts/package-files.txt': snapshot,
    };
    const result = checkPackage(fixture({}, { ...files, 'budgets.json': budgets }));
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('| dist/hooks/guard.mjs | 0.2 kB | 1.0 kB |');
    expect(result.stderr).not.toContain('dist/hooks/guard.mjs is');
    expect(result.stderr).toContain('dist/hooks/stop.mjs is 0.2 kB, over its budget');
  });

  it('names an override that is not a non-negative number', () => {
    const budgets = JSON.stringify({
      ...BUDGETS,
      hookBundle: { maxBytes: 100, overrides: { guard: 'big' } },
    });
    const result = checkPackage(fixture({}, { 'budgets.json': budgets }));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('hookBundle.overrides.guard');
  });

  it('fails when the README names a package size far from the measured one', () => {
    const row = (size: string): string =>
      `## Lightness\n\n|  | Now | Limit |\n| --- | --- | --- |\n| npm package | about ${size} kB | 300 kB |\n`;
    const stale = checkPackage(fixture({}, { 'README.md': row('250') }), '--update');
    expect(stale.status).toBe(1);
    expect(stale.stderr).toContain('says 250 for npm package, but it is 0; correct the table');
    expect(checkPackage(fixture({}, { 'README.md': row('0') }), '--update').stderr).toBe('');
  });

  it('reports publint errors', () => {
    const result = checkPackage(fixture({ main: 'dist/missing.mjs' }));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('publint:');
  });
});
