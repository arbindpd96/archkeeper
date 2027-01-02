import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { type RunResult, runScript, tempDir, tempRepo, writeFiles } from './helpers.js';

const SLUG = BRAND.npmName;
const brandedPackage = (overrides: Record<string, unknown> = {}): string =>
  JSON.stringify({ name: SLUG, bin: { [BRAND.binName]: 'dist/cli.mjs' }, ...overrides });

function checkBrand(files: Record<string, string>, untracked: Record<string, string> = {}): RunResult {
  const repo = tempRepo({ 'package.json': brandedPackage(), ...files });
  writeFiles(repo, untracked);
  return runScript('scripts/check-brand.mjs', { args: [repo] });
}

describe('check-brand', () => {
  it('accepts the slug in the brand file, package metadata, docs and the dogfood setup', () => {
    const result = checkBrand({
      'src/core/brand.ts': `const SLUG = '${SLUG}';\n`,
      'README.md': `# ${SLUG}\n`,
      'docs/adr/0001.md': `${SLUG} decision\n`,
      '.claude/hooks/guard.mjs': `export const label = '${SLUG} guard';\n`,
      '.changeset/brave-owls-sing.md': `---\n'${SLUG}': minor\n---\n\nAdd init.\n`,
      'src/cli/main.ts': 'export const ready = true;\n',
      '.claude-plugin/marketplace.json': `{ "name": "${SLUG}" }\n`,
      'plugin/.claude-plugin/plugin.json': `{ "name": "${SLUG}" }\n`,
    });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('accepts the slug in the files init writes into this repo, and in .prettierignore', () => {
    const result = checkBrand({
      [`${BRAND.stateDir}/config.json`]: `{ "$schema": "${SLUG}" }\n`,
      [`${BRAND.stateDir}/lock.json`]: `{ "kit": "${SLUG}" }\n`,
      [`${BRAND.hookDir}/guard-bash.mjs`]: `const SLUG = "${SLUG}";\n`,
      '.gitattributes': `# ${BRAND.markerPrefix}:begin base-blobs\n`,
      '.gitignore': `# ${BRAND.markerPrefix}:begin base\n`,
      '.prettierignore': `${BRAND.hookDir}/\n`,
    });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it.each([
    'src/.gitignore',
    'modules/base/files/.gitattributes',
    'examples/ts-app/.prettierignore',
    '.gitignore.bak',
    '.npmrc',
    `${BRAND.stateDir}.json`,
    `${BRAND.stateDir}-old/config.json`,
    `packages/app/${BRAND.stateDir}/config.json`,
  ])('still reports the slug in %s', (file) => {
    const result = checkBrand({ [file]: `# ${SLUG}\n` });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`${file}:1`);
  });

  it('reports a slug literal outside the allowlist with its file and line', () => {
    const result = checkBrand({ 'src/cli/main.ts': `export const a = 1;\nexport const dir = '.${SLUG}';\n` });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('src/cli/main.ts:2');
  });

  it.each([
    ['src/cli/main.ts', 'use BRAND'],
    ['.github/PULL_REQUEST_TEMPLATE.md', 'leave the name out'],
    ['modules/memory/files/CLAUDE.md', 'write {{brand.displayName}}'],
  ])('says for %s: %s', (file, advice) => {
    expect(checkBrand({ [file]: `${SLUG}\n` }).stderr).toContain(`${file}:1  "${SLUG}"`);
    expect(checkBrand({ [file]: `${SLUG}\n` }).stderr).toContain(`; ${advice}`);
  });

  it('checks untracked files, so a leak is caught before it is committed', () => {
    const result = checkBrand({}, { 'modules/memory/files/CLAUDE.md': `<!-- ${SLUG}:begin memory -->\n` });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('modules/memory/files/CLAUDE.md:1');
  });

  it('fails when the package name differs from BRAND.npmName', () => {
    const result = checkBrand({ 'package.json': brandedPackage({ name: 'other-name' }) });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('differs from BRAND.npmName');
  });

  it('fails when the bin does not map exactly BRAND.binName', () => {
    const result = checkBrand({ 'package.json': brandedPackage({ bin: { other: 'dist/cli.mjs' } }) });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('bin must map exactly one command');
  });

  it("shows git's error and the next step when the root is not a git repository", () => {
    const root = tempDir();
    writeFiles(root, { 'package.json': brandedPackage() });
    const result = runScript('scripts/check-brand.mjs', { args: [root] });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('git could not list the files');
    expect(result.stderr).toContain('not a git repository');
    expect(result.stderr).toContain('pass the repository root as the first argument');
  });
});
