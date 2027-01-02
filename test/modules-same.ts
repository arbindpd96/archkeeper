import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';
import { partIds } from '../src/core/parts.js';
import { fixtureCopy, tempDir } from './helpers.js';
import { type InitRan, KIT, runInit, runModules } from './init-helpers.js';
import { filesUnder, projectText } from './install-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { read } from './update-helpers.js';

const manifests = [...KIT.modules.values()].map((kit) => kit.manifest);

/** Every part of the kit on every preset. */
export const CASES = KIT.presets.flatMap(({ name: preset }) => partIds(KIT).map((id) => ({ preset, id })));

/** The words init needs to leave out `id`: with it, each module of the preset that needs it, all of them directly. */
export function offWords(preset: string, id: string): string {
  const others = manifests.filter((other) => other.presets.includes(preset) && other.requires.includes(id));
  return [id, ...others.map((other) => other.id)].map((name) => `-${name}`).join(',');
}

// The files in memory, since each test's folders go when it ends.
type Files = readonly (readonly [file: string, content: Buffer])[];

const made = new Map<string, Files>();

async function make(preset: string, words: string): Promise<Files> {
  const { dir } = fixtureCopy('ts-app');
  const { code, stderr } = await runInit(dir, ['--preset', preset, `--modules=${words}`, '--yes']);
  expect(code, stderr).toBe(0);
  return filesUnder(dir).map((file) => [file, readFileSync(path.join(dir, file))]);
}

/** A copy of ts-app as `init --preset <preset> --modules=<words>` leaves it; init runs once for each pair. */
export async function project(preset: string, words = ''): Promise<string> {
  const key = `${preset} ${words}`;
  const files = made.get(key) ?? (await make(preset, words));
  made.set(key, files);
  const dir = tempDir();
  for (const [file, content] of files) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  return dir;
}

/** What the project holds outside the kit's own state folder, by path. */
export function ownFiles(dir: string): Record<string, string> {
  const files = filesUnder(dir).filter((file) => !file.startsWith(`${TEST_BRAND.stateDir}/`));
  return Object.fromEntries(files.map((file) => [file, read(dir, file)]));
}

/** Runs the same `modules` words again, which must change no file, and gives what it printed. */
export async function secondRun(dir: string, words: readonly string[]): Promise<InitRan> {
  const before = projectText(dir);
  const ran = await runModules(dir, words);
  expect(ran.stdout).toContain('Nothing to change');
  expect(projectText(dir)).toBe(before);
  return ran;
}
