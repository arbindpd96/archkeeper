import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { doctorExitCode } from '../src/core/doctor/finding.js';
import { auditAt, audited, auditIn } from './doctor-audit-helpers.js';
import { reportOf } from './doctor-install-helpers.js';
import { realTemp } from './helpers.js';
import { runDoctor } from './init-helpers.js';

const TREE = `\`\`\`
my-app/
├── src/
│   ├── index.ts   # the entry
│   └── gone.ts
├── old/
│   └── a.ts
└── package.json
\`\`\`
`;
const MANY = `\`\`\`\n├── src/\n├── gone.ts\n${'├── package.json\n'.repeat(1_000)}\`\`\`\n`;
const TREE_FILES = { 'src/index.ts': '', 'package.json': '{}' };
const SCRIPTS = { 'package.json': '{"scripts":{"test":"vitest","lint":"eslint ."}}' };
const LINES = ['Alpha', 'Beta', 'Gamma'].map(
  (word) => `- ${word}: keep this line long enough to be counted.`,
);
const LONG = 'long enough to count as one more line';
const COMMON = `# A ${LONG}\n\n| A ${LONG} |\n\n[A](a.md) ${LONG}\n`;
const SHARED = `${LINES.join('\n')}\n`;

describe('MEM-32, a file tree with an entry that is not there', () => {
  it('reports a file and a folder that are gone, and not what the folder held', () => {
    expect(audited({ ...TREE_FILES, 'CLAUDE.md': TREE })).toEqual([
      'MEM-32 info CLAUDE.md:5',
      'MEM-32 info CLAUDE.md:6',
    ]);
  });

  it('reads a tree drawn in ASCII, and one of a folder that its first line names', () => {
    const drawn = '```\nsrc\n|-- a.ts\n|-- b.ts\n`-- gone.ts\n```\n';
    expect(audited({ 'CLAUDE.md': drawn, 'src/a.ts': '', 'src/b.ts': '' })).toEqual([
      'MEM-32 info CLAUDE.md:5',
    ]);
  });

  it.each([
    [
      'a tree of which more than half is gone',
      '```\n├── src/\n├── package.json\n├── a.ts\n├── b.ts\n└── c.ts\n```\n',
    ],
    ['a file named without its extension', '```\nsrc/\n├── index\n└── index.ts\n```\n'],
    ['a tree of more than 1,000 entries', MANY],
    ['an example', `An example of a package:\n\n${TREE}`],
    ['a planned layout', `The target layout:\n\n${TREE}`],
    ['a tree of another project', TREE.replaceAll('src', 'lib').replace('package.json', 'go.mod')],
    [
      'remarks, placeholders and more',
      '```\n├── src/\n├── package.json\n├── ...\n├── <name>/\n│   └── a.ts\n└── (more)\n```\n',
    ],
    ['build output', '```\n├── src/\n├── package.json\n└── dist/\n```\n'],
    ['an entry marked as optional', '```\n├── src/\n├── package.json\n└── x.json  # optional\n```\n'],
  ])('says nothing of %s', (_name, text) => {
    expect(auditIn({ ...TREE_FILES, 'CLAUDE.md': text }).filter(({ id }) => id === 'MEM-32')).toEqual([]);
  });
});

describe('MEM-33, a term that has ended', () => {
  it.each([
    'Do not touch billing until 2026-03-01.',
    'The code freeze expires on March 3, 2026.',
    'Use the old API until the end of March 2026.',
    'The migration is due by 2026-11.',
    'Keep the shim till 3rd Mar 2026.',
  ])('reports %s', (text) => {
    expect(audited({ 'CLAUDE.md': `# App\n\n${text}\n` })).toEqual(['MEM-33 info CLAUDE.md:3']);
  });

  it.each([
    'Do not touch billing until 2026-12-29.',
    'The freeze lasts until December 2026.',
    'Node 18 was supported until 2025-04-30.',
    'Rows until 2024-01-01 have no tenant.',
    'Released on 2024-05-01.',
    '---\nnote: until 2024-01-01\n---',
    'Wait until 2024-01-01T00:00 in the test.',
    '`until 2024-13` is no date, and neither is until 20240101.',
  ])('says nothing of %s', (text) => {
    expect(audited({ 'CLAUDE.md': `${text}\n` })).toEqual([]);
  });

  it('leaves code, comments and imported documents alone', () => {
    const term = 'Frozen until 2026-03-01.';
    const text = `@log.md\n\n<!--\n${term}\n-->\n\n\`\`\`\n${term}\n\`\`\`\n`;
    expect(audited({ 'CLAUDE.md': text, 'log.md': `${term}\n` })).toEqual([]);
  });
});

describe('MEM-34, no command that checks a change', () => {
  it('names the scripts that no memory file mentions', () => {
    const [finding] = auditIn({
      ...SCRIPTS,
      'CLAUDE.md': 'Tests live in `src/test/`.\n',
      '.claude/rules/a.md': 'Use tabs.\n',
    });
    expect(finding).toMatchObject({ id: 'MEM-34', severity: 'info', file: 'CLAUDE.md', line: null });
    expect(finding?.problem).toContain('test, lint');
  });

  it.each([
    ['the command in code', { 'CLAUDE.md': 'Run `npm test`.\n' }],
    ['the command in a sentence', { 'CLAUDE.md': 'Run pnpm run test:unit first.\n' }],
    ['another runner', { 'CLAUDE.md': '```sh\nnpx vitest run\n```\n' }],
    ['a rule that names it', { 'CLAUDE.md': 'x\n', '.claude/rules/a.md': 'Run `npm run lint`.\n' }],
    ['no script but a build', { 'CLAUDE.md': 'x\n', 'package.json': '{"scripts":{"build":"tsc"}}' }],
    [
      "npm's own placeholder",
      { 'CLAUDE.md': 'x\n', 'package.json': '{"scripts":{"test":"echo \\"Error: no test specified\\""}}' },
    ],
    [
      'settings that leave out files',
      { 'CLAUDE.md': 'x\n', '.claude/settings.json': '{"claudeMdExcludes":["**/x/{a,b}.md"]}' },
    ],
  ])('says nothing of %s', (_name, files) => {
    expect(audited({ ...SCRIPTS, ...files }).filter((row) => row.startsWith('MEM-34'))).toEqual([]);
  });
});

describe('MEM-35, lines that two files share', () => {
  it('reports three long lines that load twice, once for the pair', () => {
    expect(audited({ 'CLAUDE.md': `@a.md\n\n${SHARED}`, 'a.md': `# A\n\n${SHARED}` })).toEqual([
      'MEM-35 info a.md:3',
    ]);
  });

  it.each([
    ['a heading, a table row and a link', { 'CLAUDE.md': `@a.md\n\n${COMMON}`, 'a.md': COMMON }],
    ['two lines', { 'CLAUDE.md': `@a.md\n\n${SHARED}`, 'a.md': LINES.slice(1).join('\n') }],
    ['a file that no session starts with', { 'CLAUDE.md': SHARED, 'a.md': SHARED }],
    [
      'a rule that loads with its files only',
      { 'CLAUDE.md': SHARED, '.claude/rules/r.md': `---\npaths: '**'\n---\n${SHARED}` },
    ],
    ['lines repeated in one file', { 'CLAUDE.md': SHARED + SHARED }],
    [
      'the same code',
      { 'CLAUDE.md': `@a.md\n\n\`\`\`\n${SHARED}\`\`\`\n`, 'a.md': `\`\`\`\n${SHARED}\`\`\`\n` },
    ],
  ])('says nothing of %s', (_name, files) => {
    expect(audited(files)).toEqual([]);
  });
});

describe('MEM-36, a rule that nothing enforces', () => {
  const settings = '.claude/settings.json';

  it.each([
    ['Never read the .env file.', 'reading .env files'],
    ["Don't force-push to main.", 'a force push'],
    ['You must not run `rm -rf`.', 'rm -rf'],
    ['Do not commit with --no-verify.', '--no-verify'],
  ])('reports %s', (text, name) => {
    const [finding, more] = auditIn({ 'CLAUDE.md': `# App\n${text}\n` });
    expect(finding).toMatchObject({ id: 'MEM-36', severity: 'info', file: 'CLAUDE.md', line: 2 });
    expect(finding?.problem).toContain(name);
    expect(more).toBeUndefined();
  });

  it.each([
    'Never commit the .env file.',
    'Never force-push without asking.',
    'Do not edit a.ts. Read the .env file.',
    'Read the .env file first.',
  ])('says nothing of %s', (text) => {
    expect(audited({ 'CLAUDE.md': `${text}\n` })).toEqual([]);
  });

  it.each([
    ['a deny rule', '{"permissions":{"deny":["Read(.env)"]}}'],
    ['a hook', '{"hooks":{"PreToolUse":[{"hooks":[]}]}}'],
    ['a sandbox', '{"sandbox":{"enabled":true}}'],
    ['settings no one can read', '{'.repeat(600)],
  ])('says nothing where there is %s', (_name, text) => {
    const rows = audited({ 'CLAUDE.md': 'Never read the .env file.\n', [settings]: text });
    expect(rows.filter((row) => row.startsWith('MEM-36'))).toEqual([]);
  });

  it('is not quiet for settings that enforce nothing', () => {
    const text = '{"permissions":{"allow":["Bash(ls)"],"deny":[]}}';
    expect(audited({ 'CLAUDE.md': 'Never read the .env file.\n', [settings]: text })).toEqual([
      'MEM-36 info CLAUDE.md:1',
    ]);
  });
});

describe('MEM-37, a line that is only a platitude', () => {
  it.each([
    'Write clean, readable and maintainable code.',
    '- Always follow best practices',
    '1. Format code properly.',
    '* Be careful!',
  ])('reports %s', (text) => {
    expect(audited({ 'CLAUDE.md': `${text}\n` })).toEqual(['MEM-37 info CLAUDE.md:1']);
  });

  it.each([
    'Write clean code: no function over 50 lines.',
    '- Follow best practices\n  - Use named exports',
    'Follow the practices in docs.',
    'Be careful with `src/billing`, which has no tests.',
    '```\nWrite clean code.\n```',
  ])('says nothing of %s', (text) => {
    expect(audited({ 'CLAUDE.md': `${text}\n` })).toEqual([]);
  });
});

describe('the heuristics as a whole', () => {
  const secret = 'hunter2-not-for-print';
  const files = {
    ...TREE_FILES,
    ...SCRIPTS,
    'CLAUDE.md': `@a.md\n\n${TREE}\n${SHARED}\nFrozen until 2026-03-01 ${secret}\n\nNever read .env ${secret}\n\nBe careful.\n`,
    'a.md': SHARED,
  };

  it('are notes, which change no exit code, and quote no line', async () => {
    const findings = auditIn(files);
    const ids = new Set(findings.map(({ id }) => id));
    expect([...ids].sort()).toEqual(['MEM-32', 'MEM-33', 'MEM-34', 'MEM-35', 'MEM-36', 'MEM-37']);
    expect(findings.every(({ severity }) => severity === 'info')).toBe(true);
    expect(doctorExitCode(findings, true)).toBe(0);
    expect(JSON.stringify(findings)).not.toContain(secret);
    const ran = await runDoctor(realTemp(files), ['--json', '--strict'], { brand: BRAND });
    expect(ran.code).toBe(0);
    expect(reportOf(ran.stdout).findings.map(({ id }) => id)).toContain('MEM-33');
  });

  it('say nothing of the memory files and rules of this repository', () => {
    const root = path.resolve(import.meta.dirname, '..');
    const rules = readdirSync(path.join(root, '.claude/rules')).map((name) => `.claude/rules/${name}`);
    const own = ['CLAUDE.md', 'AGENTS.md', ...rules, '.claude/settings.json', 'package.json'].map(
      (name) => [name, readFileSync(path.join(root, name), 'utf8')] as const,
    );
    const found = auditAt(realTemp(Object.fromEntries(own)));
    expect(found.filter(({ id }) => id >= 'MEM-32')).toEqual([]);
  });
});
