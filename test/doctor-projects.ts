import { appendFileSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { doctorView } from '../src/cli/doctor-view.js';
import { BRAND } from '../src/core/brand.js';
import { checkContext } from '../src/core/doctor/check-context.js';
import type { DoctorFinding } from '../src/core/doctor/finding.js';
import { withKitFix } from '../src/core/doctor/kit-fix.js';
import { memoryDrafts, settledFindings } from '../src/core/doctor/memory-checks.js';
import type { MemoryView } from '../src/core/doctor/view.js';
import type { Lock } from '../src/core/lock.js';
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

/** What MEM-01 to MEM-19 alone find, so that a test of one of them is not about the audit's checks too. */
export function memoryFindings(view: MemoryView, lock?: Lock): DoctorFinding[] {
  const context = checkContext(view);
  const drafts = memoryDrafts(context, { lock });
  return settledFindings(
    context,
    drafts.map((draft) => withKitFix(context, draft, lock)),
  );
}

/** What the memory checks find in a project folder, with an empty home folder elsewhere, and the estimate they end on. */
export function allFindingsAt(dir: string, lock?: Lock): DoctorFinding[] {
  return memoryFindings(doctorView(realpathSync.native(dir), realTemp()), lock);
}

/** Findings without MEM-13, which every project with a memory file gets. */
export function withoutEstimate(findings: readonly DoctorFinding[]): DoctorFinding[] {
  return findings.filter(({ id }) => id !== 'MEM-13');
}

/** {@link allFindingsAt}, {@link withoutEstimate}. */
export function findingsAt(dir: string, lock?: Lock): DoctorFinding[] {
  return withoutEstimate(allFindingsAt(dir, lock));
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

async function initialisedRepository(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  await runInit(dir, ['--yes'], { brand: BRAND });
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

const RULE = [
  'Read `docs/broken/moved.md`.',
  '',
  'Run `npm run no-such-script`, then `node docs/broken/gone.mjs`.',
  '',
  '<<<<<<< HEAD',
  'Ours.',
  '=======',
  'Theirs.',
  '>>>>>>> branch',
  '',
].join('\n');
const RULE_FILES = {
  '.claude/AGENTS.md': 'Rules no one imports.\n',
  '.claude/rules/broken.md': RULE,
  '.claude/rules/idle.md': '---\npaths: "services/api/**"\n---\nIdle.\n',
  '.claude/rules/long.md': 'Long.\n'.repeat(200),
  '.claude/settings.local.json':
    '{\n  "pluginConfigs": { "cc-plugin-agents-md@builtin": { "mode": "both" } }\n}\n',
};
const RULE_ROWS: readonly FindingRow[] = [
  { id: 'MEM-14', severity: 'warn', file: '.claude/rules/broken.md', line: 1 },
  { id: 'MEM-16', severity: 'warn', file: '.claude/rules/broken.md', line: 3 },
  { id: 'MEM-17', severity: 'warn', file: '.claude/rules/broken.md', line: 3 },
  { id: 'MEM-18', severity: 'error', file: '.claude/rules/broken.md', line: 5 },
  { id: 'MEM-15', severity: 'info', file: '.claude/rules/idle.md', line: 2 },
  { id: 'MEM-12', severity: 'warn', file: '.claude/rules/long.md', line: null },
  { id: 'MEM-10', severity: 'info', file: '.claude/settings.local.json', line: 2 },
  { id: 'MEM-09', severity: 'warn', file: 'CLAUDE.md', line: null },
];

/** An initialised project with one problem for each of MEM-01 to MEM-19 but MEM-11 and MEM-13, each at a known line. */
export async function brokenMemoryProject(): Promise<DoctorProject> {
  const dir = await initialisedRepository();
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
  writeFiles(dir, RULE_FILES);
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
      ...RULE_ROWS,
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
  'Name files `docs/<topic>.md` or `docs/**/*.md`, answer `and/or`, and never add `docs/old.md`.',
  'Build into `dist/app.js`, keep `notes/today.md` to yourself, and run `npm run <script>`.',
  '',
  'A heading',
  '=======',
  '',
  '```sh',
  'cd ../other && npm run deploy',
  './release.sh',
  '```',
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
  const dir = await initialisedRepository();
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
