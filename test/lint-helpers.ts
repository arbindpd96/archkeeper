import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';
import { realTemp, writeFiles } from './helpers.js';
import { runInit } from './init-helpers.js';
import { LOCK, read } from './update-helpers.js';

/** The ESLint config the kit creates. */
export const ESLINT = 'eslint.config.mjs';

/** The Ruff config the kit creates. */
export const RUFF = 'ruff.toml';

/** Both linter configs, in the order init plans them. */
export const TARGETS = [ESLINT, RUFF];

/** A TypeScript project without a linter. */
export const TS = {
  'package.json': '{ "devDependencies": { "typescript": "^6.0.0" } }\n',
  'tsconfig.json': '{}\n',
};

/** A Python project without a linter. */
export const PY = { 'pyproject.toml': '[project]\nname = "app"\n' };

/** A project of both stacks without a linter. */
export const ALL = { ...TS, ...PY };

/** A package.json with the given fields. */
export const packageWith = (fields: object): string => JSON.stringify({ name: 'app', ...fields });

/** A project in a folder of its own, so a test can put files in the folder above it. */
export function project(files: Record<string, string>): string {
  const dir = path.join(realTemp(), 'app');
  mkdirSync(dir);
  writeFiles(dir, files);
  return dir;
}

/** The linter configs of the kit's names that a project holds. */
export function created(dir: string): string[] {
  return TARGETS.filter((file) => existsSync(path.join(dir, file)));
}

/** What init --verbose prints on a project where it must neither create nor record `target`. */
export async function leftAlone(dir: string, target: string, ...args: string[]): Promise<string> {
  const { code, stdout } = await runInit(dir, ['--yes', '--verbose', ...args]);
  expect(code).toBe(0);
  const lock = JSON.parse(read(dir, LOCK)) as { files: object };
  expect(lock.files).not.toHaveProperty([target]);
  return stdout;
}
