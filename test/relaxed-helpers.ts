import { expect } from 'vitest';
import { fixtureCopy, tempDir, writeFiles } from './helpers.js';
import { runInit } from './init-helpers.js';
import { CONFIG, configure, read, SETTINGS } from './update-helpers.js';

/** The scripted run that says yes to the relaxed preset by its name. */
export const RELAXED = ['--yes', '--permissions', 'relaxed'];
/** The check commands init detects in examples/ts-app. */
export const CHECKS = ['npm run build', 'npm run test', 'npm run lint'];
/** The allow rules of {@link CHECKS}. */
export const RULES = CHECKS.map((command) => `Bash(${command})`);

interface Config {
  readonly options?: { readonly safety?: { readonly checkCommands?: readonly string[] } };
}

/** The allow rules in a project's settings, undefined without any. */
export function allowed(dir: string): readonly string[] | undefined {
  return (JSON.parse(read(dir, SETTINGS)) as { permissions: { allow?: string[] } }).permissions.allow;
}

/** The check commands a project's config records. */
export function recorded(dir: string): readonly string[] | undefined {
  return (JSON.parse(read(dir, CONFIG)) as Config).options?.safety?.checkCommands;
}

/** Writes a permission preset and options of the safety module into the config by hand. */
export function choose(dir: string, preset: string, safety: object = {}): void {
  configure(dir, { options: { permissions: { preset }, safety } });
}

/** A settings file with these allow rules and nothing else. */
export function settingsWith(allow: readonly string[]): string {
  return `${JSON.stringify({ permissions: { allow } }, null, 2)}\n`;
}

/** A copy of examples/ts-app after `init` with these arguments, with allow rules the person had before it. */
export async function initialised(
  args: readonly string[],
  ownRules: readonly string[] = [],
): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  if (ownRules.length > 0) writeFiles(dir, { [SETTINGS]: settingsWith(ownRules) });
  const result = await runInit(dir, args);
  expect(result.code, result.stderr).toBe(0);
  return dir;
}

/** A folder with only a package.json that has these scripts. */
export function project(scripts: object): string {
  const dir = tempDir();
  writeFiles(dir, { 'package.json': JSON.stringify({ name: 'x', scripts }) });
  return dir;
}

/** Output with its line breaks and indents as single spaces. */
export const inOneLine = (text: string): string => text.replaceAll(/\s+/g, ' ');
