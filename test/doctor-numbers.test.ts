import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { REPO_ROOT } from './helpers.js';

const SOURCES = ['src/cli', 'src/core/doctor'];

function installNumbers(folder: string): number[] {
  return readdirSync(path.join(REPO_ROOT, folder))
    .filter((name) => name.endsWith('.ts'))
    .map((name) => readFileSync(path.join(REPO_ROOT, folder, name), 'utf8'))
    .flatMap((text) => [...text.matchAll(/'INS-(\d+)'/gu)].map(([, digits]) => Number(digits)));
}

it("the map gives the range of doctor's install findings that the code has, with no gap in it", () => {
  const map = readFileSync(path.join(REPO_ROOT, 'docs/architecture.md'), 'utf8');
  const [, first, last] = /`doctor` checks the install \(INS-(\d+) to INS-(\d+)\)/u.exec(map) ?? [];
  const found = [...new Set(SOURCES.flatMap(installNumbers))].sort((left, right) => left - right);
  expect(found).toEqual(Array.from({ length: found.length }, (_, index) => index + 1));
  expect([Number(first), Number(last)]).toEqual([found[0], found.at(-1)]);
});
