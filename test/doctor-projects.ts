import { appendFileSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { doctorView } from '../src/cli/doctor-view.js';
import type { DoctorFinding } from '../src/core/doctor/finding.js';
import { memoryFindings } from '../src/core/doctor/memory-checks.js';
import type { MemoryView } from '../src/core/doctor/view.js';
import { canSymlink, fixtureCopy, git, realTemp, writeFiles } from './helpers.js';
import { runInit } from './init-helpers.js';

/** Where a finding is and how serious it is. */
export type FindingRow = Pick<DoctorFinding, 'id' | 'severity' | 'file' | 'line'>;

/** A project built in a temp folder, with the findings the memory checks must give on it. */
export interface DoctorProject {
  readonly dir: string;
  readonly expected: readonly FindingRow[];
}

export function rowsOf(findings: readonly DoctorFinding[]): FindingRow[] {
  return findings.map(({ id, severity, file, line }) => ({ id, severity, file, line }));
}

/** What the memory checks find in a project folder, with an empty home folder elsewhere. */
export function findingsAt(dir: string): DoctorFinding[] {
  return memoryFindings(doctorView(realpathSync.native(dir), realTemp()));
}

/** doctor's view of a folder, with the files opened through it, in order. */
export function watchedView(dir: string): { readonly view: MemoryView; readonly opened: string[] } {
  const view = doctorView(dir, realTemp());
  const opened: string[] = [];
  const watched =
    <T>(open: (file: string) => T) =>
    (file: string): T => {
      opened.push(file);
      return open(file);
    };
  return { view: { ...view, bytes: watched(view.bytes), read: watched(view.read) }, opened };
}

/** What the memory checks find in a temp folder with these files. */
export function findingsIn(files: Record<string, string>): DoctorFinding[] {
  return findingsAt(realTemp(files));
}

/** `id severity file:line` of each finding in a temp folder with these files. */
export function seen(files: Record<string, string>): string[] {
  return findingsIn(files).map(line);
}

/** One finding on one line, for a test to compare. */
export function line({ id, severity, file, line: at }: DoctorFinding): string {
  return `${id} ${severity} ${file ?? '-'}:${String(at ?? '-')}`;
}

async function initialised(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  await runInit(dir, ['--yes']);
  git(dir, 'init', '-q');
  return dir;
}

const BROKEN = 'docs/broken';
const INDEX = [
  '# Broken',
  '',
  '[ref]: https://example.com/@x.md',
  '',
  '@./gone.md',
  '',
  '@./style.md.',
  '',
  '@./CASE.md',
  '',
  '@~/notes.md',
  '',
  '`@./quoted.md`',
  '',
  '@./nul.md',
  '',
  '@./hop2.md',
  '',
  '```sh',
  'npm test',
  '',
  '@./after.md',
  '',
].join('\n');

/** An initialised project with one problem for each of MEM-01 to MEM-08 and MEM-19, each at a known line. */
export async function brokenMemoryProject(): Promise<DoctorProject> {
  const dir = await initialised();
  appendFileSync(path.join(dir, 'CLAUDE.md'), `\n@${BROKEN}/index.md\n`);
  const files = {
    'index.md': INDEX,
    'style.md': 'Style.\n',
    'case.md': 'Case.\n',
    'quoted.md': 'Quoted.\n',
    'after.md': 'After.\n',
    'nul.md': 'One.\n\n@./a\0b.md\n',
    'hop2.md': '@./hop3.md\n',
    'hop3.md': '@./hop4.md\n\n@./latin1.md\n',
    'hop4.md': '@./hop5.md\n',
    'hop5.md': 'Five.\n',
  };
  writeFiles(path.join(dir, BROKEN), files);
  writeFileSync(path.join(dir, BROKEN, 'latin1.md'), Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]));
  const row = (
    id: string,
    severity: FindingRow['severity'],
    file: string,
    at: number | null,
  ): FindingRow => ({
    id,
    severity,
    file: `${BROKEN}/${file}`,
    line: at,
  });
  return {
    dir,
    expected: [
      row('MEM-05', 'error', 'hop4.md', 1),
      row('MEM-01', 'error', 'index.md', 5),
      row('MEM-02', 'error', 'index.md', 7),
      row('MEM-06', 'warn', 'index.md', 9),
      row('MEM-07', 'info', 'index.md', 11),
      row('MEM-03', 'warn', 'index.md', 13),
      row('MEM-04', 'warn', 'index.md', 19),
      row('MEM-19', 'info', 'latin1.md', null),
      row('MEM-08', 'error', 'nul.md', 3),
    ],
  };
}

const LOOKS_BROKEN = [
  '',
  '## Words that only look like imports',
  '',
  'Ask @alice or @acme/ui about @types/node, and extend @tsconfig/node22/tsconfig.json there.',
  'Use @pytest.fixture, @app.route, @param and @media as usual, and `@docs/none.md` in prose.',
  'Name files @docs/{topic}.md, @docs/<topic>.md or @$DOCS/topic.md, and run /update-map.',
  'See src/cli.ts:42, [the guide](My%20Doc.md), src/lib/utils and process.execPath.',
  '',
  '```md',
  '@docs/none.md',
  '```',
  '',
  '<!-- @docs/none.md -->',
  '',
  '@docs/words.md',
  '',
].join('\n');

/** An initialised project that looks broken and is not: no error and no warning may come of it (#42). */
export async function lookBrokenProject(): Promise<DoctorProject> {
  const dir = await initialised();
  const manifest = path.join(dir, 'package.json');
  const parsed = JSON.parse(readFileSync(manifest, 'utf8')) as Record<string, object>;
  const devDependencies = { ...parsed.devDependencies, '@tsconfig/node22': '22.0.0' };
  writeFileSync(manifest, JSON.stringify({ ...parsed, devDependencies }));
  appendFileSync(path.join(dir, 'CLAUDE.md'), LOOKS_BROKEN);
  appendFileSync(path.join(dir, 'AGENTS.md'), '\nThe rest is in @CLAUDE.md\n');
  appendFileSync(path.join(dir, '.gitignore'), '\nnotes/\n');
  writeFiles(dir, { 'docs/words.md': '@../notes/today.md\n', 'guide/a.md': 'A guide.\n' });
  if (canSymlink()) {
    symlinkSync('../guide', path.join(dir, 'docs/linked'));
    appendFileSync(path.join(dir, 'CLAUDE.md'), '\n@docs/linked/a.md\n');
  }
  return { dir, expected: [{ id: 'MEM-01', severity: 'info', file: 'docs/words.md', line: 1 }] };
}
