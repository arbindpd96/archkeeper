import path from 'node:path';
import { ESLint } from 'eslint';
import { getFileInfo } from 'prettier';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { REPO_ROOT, runScript, tempRepo } from './helpers.js';

const GENERATED = `${BRAND.hookDir}/guard-bash.mjs`;
const COMMENTED_OUT_CODE = 'export const a = 1;\n// return a;\n';

// The kit compares its hook bundles with the bytes it wrote, so a tool that rewrites one makes it look edited (#45).
describe("this repo's own tools and the hook folder init generates", () => {
  it.each([
    [GENERATED, true],
    ['.claude/hooks/guard-bash.mjs', false],
    [`.claude/hooks/${BRAND.npmName}-extra/a.mjs`, false],
    [`src/${GENERATED}`, false],
  ])('Prettier, ESLint and check-comments skip %s: %s', async (file, skipped) => {
    const { ignored } = await getFileInfo(path.join(REPO_ROOT, file), {
      ignorePath: path.join(REPO_ROOT, '.prettierignore'),
    });
    expect(ignored).toBe(skipped);
    expect(await new ESLint({ cwd: REPO_ROOT }).isPathIgnored(file)).toBe(skipped);
    const repo = tempRepo({ [file]: COMMENTED_OUT_CODE });
    expect(runScript('scripts/check-comments.mjs', { cwd: repo }).status).toBe(skipped ? 0 : 1);
    expect(runScript('scripts/check-comments.mjs', { cwd: repo, args: [file] }).status).toBe(skipped ? 0 : 1);
  });
});
