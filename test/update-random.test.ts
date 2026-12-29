import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { exactHash } from '../src/core/hash.js';
import { fixtureCopy, REPO_ROOT } from './helpers.js';
import { filesUnder } from './install-helpers.js';
import { runInit, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { changesIn, edit, kitWith, type NEXT, read, reportOf, type UpdateReport } from './update-helpers.js';
import { WHY } from './update-merge-paths.js';

const FILES = ['AGENTS.md', WHY] as const;
const SOURCES = ['modules/base/files/agents.md', 'modules/knowledge/files/skill-why.md'] as const;
const SEED = 90_125;
const PROJECTS = 10;
const BOM = '\u{feff}';
const MARKER = /^(?:<{7}|\|{7}|={7}|>{7})(?: .*)?\r?\n/gmu;
const OPENING = /^<{7} .*\r?\n/mu;
const MINE = /^u\d+: /u;
/** What the user's side of a random edit leaves alone: frontmatter fences, block markers and conflict markers. */
const RESERVED = /^\ufeff?(?:---|<!-- |[<>|=]{7})/u;
const ODD = ['é ü 漢字', '🙂', 'ends in spaces  ', '\ttab', '\u2028sep', '$& $1', '# h', '- x', '---', '> q'];

interface Dice {
  readonly below: (limit: number) => number;
  readonly chance: (part: number) => boolean;
}

// The mulberry32 generator, so a failure comes back with the same seed.
function diceOf(seed: number): Dice {
  let state = seed;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
  return { below: (limit) => Math.floor(next() * limit), chance: (part) => next() < part };
}

function changeKitLine(lines: string[], at: number, version: number, dice: Dice): void {
  const line = lines[at] ?? '';
  if (line === '' || line.includes('{{')) return;
  const act = dice.below(4);
  if (act < 2) lines[at] = `${line} (kit ${String(version)})`;
  else if (act === 2) lines.splice(at, 0, `Kit line ${String(version)}.${String(at)}`);
  else lines.splice(at, 1);
}

function laterKit(text: string, version: number, dice: Dice): string {
  const lines = text.replace(/\n$/u, '').split('\n');
  const start = lines[0] === '---' ? lines.indexOf('---', 1) + 1 : 0;
  if (start > 0 && dice.chance(0.25)) lines[2] = `${lines[2] ?? ''} Kit ${String(version)}.`;
  for (let left = 1 + dice.below(3); left > 0; left -= 1) {
    changeKitLine(lines, start + dice.below(lines.length - start), version, dice);
  }
  return `${lines.join('\n')}\n`;
}

let written = 0;

function userEdit(text: string, dice: Dice): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(eol);
  for (let left = 1 + dice.below(4); left > 0; left -= 1) {
    const at = 1 + dice.below(lines.length - 1);
    const line = lines[at] ?? '';
    written += 1;
    const mine = `u${String(written)}: ${ODD[dice.below(ODD.length)] ?? ''}`;
    const act = dice.below(10);
    if (act < 6 || RESERVED.test(line) || MINE.test(line)) lines.splice(at, 0, mine);
    else if (act < 8) lines[at] = `${mine} ${line}`;
    else lines.splice(at, 1);
  }
  return lines.join(eol);
}

// How a user's editor may have saved a file: with CRLF, a byte-order mark, or no last line ending.
function respell(text: string, dice: Dice): string {
  const ended = dice.chance(0.3) ? text.replace(/\n$/u, '') : text;
  return (dice.chance(0.15) ? BOM : '') + (dice.chance(0.3) ? ended.replaceAll('\n', '\r\n') : ended);
}

// Between two updates a user edits, takes a file they were offered away, and resolves a conflict, or half of it.
function useProject(dir: string, dice: Dice): void {
  for (const file of FILES) {
    if (dice.chance(0.8)) edit(dir, file, (text) => userEdit(text, dice));
    for (const beside of [`${file}.rej`, `${file}${TEST_BRAND.sidecarSuffix}`]) {
      if (existsSync(path.join(dir, beside)) && dice.chance(0.5)) unlinkSync(path.join(dir, beside));
    }
    if (dice.chance(0.4)) edit(dir, file, (text) => text.replace(dice.chance(0.8) ? MARKER : OPENING, ''));
  }
}

const userLines = (text: string): string[] => text.split(/\r?\n/u).filter((line) => MINE.test(line));

function outsideBlock(text: string): string[] {
  return [
    text.slice(0, text.indexOf('<!-- acmekit:begin agent-rules -->')),
    text.slice(text.indexOf('<!-- acmekit:end agent-rules -->')),
  ];
}

function projectBytes(dir: string): string[] {
  return filesUnder(dir)
    .filter((file) => !file.startsWith(`${TEST_BRAND.stateDir}/local/`))
    .map((file) => `${file} ${exactHash(readFileSync(path.join(dir, file)))}`);
}

function expectKept(dir: string, before: readonly string[], report: UpdateReport, label: string): void {
  for (const [index, file] of FILES.entries()) {
    const [was, now] = [before[index] ?? '', read(dir, file)];
    expect(userLines(now), `${label} ${file}`).toEqual(userLines(was));
    expect(now.startsWith(BOM), label).toBe(was.startsWith(BOM));
    if (file === 'AGENTS.md') expect(outsideBlock(now), label).toEqual(outsideBlock(was));
    if (was.includes('\r\n')) expect(now, label).not.toMatch(/(?<!\r)\n/u);
    const saved = path.join(dir, report.applied?.backup ?? '', exactHash(was));
    if (now !== was) expect(existsSync(saved), `${label} ${file} is in the backup`).toBe(true);
  }
}

async function updateAndCheck(
  dir: string,
  kit: Pick<typeof NEXT, 'catalog'> & { version: string },
  style: string,
  label: string,
): Promise<string[]> {
  const args = ['--json', '--conflict', style];
  const before = FILES.map((file) => read(dir, file));
  const untouched = projectBytes(dir);
  const told = reportOf((await runUpdate(dir, ['--check', ...args], kit)).stdout);
  expect(projectBytes(dir), `${label} --check writes nothing`).toEqual(untouched);

  const ran = await runUpdate(dir, ['--yes', ...args], kit);
  expect(ran.stderr.includes('Try:'), `${label} ${ran.stderr}`).toBe(false);
  const report = reportOf(ran.stdout);
  const { plan, conflicts, sidecars } = report;
  expect(told, label).toMatchObject({ plan, conflicts, sidecars });
  expect(ran.code, label).toBe(conflicts.length + sidecars.length > 0 ? 2 : 0);
  expectKept(dir, before, report, label);

  const settled = projectBytes(dir);
  const again = await runUpdate(dir, ['--yes', ...args], kit);
  expect(changesIn(reportOf(again.stdout)), `${label} second run`).toEqual([]);
  expect(projectBytes(dir), `${label} second run`).toEqual(settled);
  expect(again.code, label).toBe(ran.code);
  return changesIn(report).map((change) => change.split(' ')[0] ?? '');
}

describe('three kit versions in a row, with user edits between them (ADR-0014)', () => {
  it('lose no user line, tell in --check what they do, and settle after each', async () => {
    const dice = diceOf(SEED);
    const seen = new Set<string>();
    const shipped = SOURCES.map((source) => readFileSync(path.join(REPO_ROOT, source), 'utf8'));
    for (let project = 0; project < PROJECTS; project += 1) {
      const { dir } = fixtureCopy('ts-app');
      expect((await runInit(dir, ['--yes'])).code).toBe(0);
      for (const file of FILES) writeFileSync(path.join(dir, file), respell(read(dir, file), dice));
      let texts = shipped;
      for (const version of [1, 2, 3]) {
        texts = texts.map((text) => laterKit(text, version, dice));
        const own = SOURCES.map((source, index) => [source, () => texts[index] ?? ''] as const);
        const kit = { version: `1.${String(version)}.0`, catalog: kitWith(Object.fromEntries(own)) };
        useProject(dir, dice);
        const label = `project ${String(project)}, kit ${kit.version}`;
        const style = dice.chance(0.5) ? 'markers' : 'rej';
        for (const kind of await updateAndCheck(dir, kit, style, label)) seen.add(kind);
      }
    }
    expect([...seen]).toEqual(expect.arrayContaining(['merge', 'conflict', 'sidecar']));
  }, 60_000);
});
