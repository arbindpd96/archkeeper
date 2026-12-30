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
  it('gives one note for a tree, and does not count what a folder that is gone held', () => {
    const [finding, more] = auditIn({ ...TREE_FILES, 'CLAUDE.md': `${TREE}\n${TREE}` });
    expect(finding).toMatchObject({ id: 'MEM-32', severity: 'info', file: 'CLAUDE.md', line: 5 });
    expect(finding?.problem).toBe(
      'this file tree shows src/gone.ts, which is not there. The same goes for 1 more of the entries in this tree.',
    );
    expect(more).toMatchObject({ id: 'MEM-32', line: 15 });
  });

  it('leaves entries that are built out of the count', () => {
    const drawn = '```\n├── src/\n├── package.json\n├── dist/\n└── gone.ts\n```\n';
    const findings = auditIn({ ...TREE_FILES, 'CLAUDE.md': drawn });
    expect(findings.map(({ problem }) => problem)).toEqual([
      'this file tree shows gone.ts, which is not there.',
    ]);
  });

  it.each([
    ['an entry that is planned', 'Layout:', 'server/   # TODO, not there yet'],
    ['an entry that is planned, in German', 'Layout:', 'server/   # geplant'],
    ['files to add', 'To add a feature, add these files:', 'feature.ts'],
    ['a planned tree in German', 'Geplante Struktur:', 'server/'],
    ['a planned tree by its heading', '## Planned layout\n\nWe move there.\n\nIn short:', 'server/'],
    ['a move', 'Layout:', 'a.ts -> src/index.ts'],
    ['a move with a drawn arrow', 'Layout:', 'a.ts → src/index.ts'],
    ['a private file', 'Layout:', '.env'],
    ['a sentence', 'Layout:', 'a.md please run the script setup.sh first'],
  ])('says nothing of %s', (_name, intro, entry) => {
    const text = `# App\n\n${intro}\n\n\`\`\`\n├── src/\n├── package.json\n└── ${entry}\n\`\`\`\n`;
    expect(audited({ ...TREE_FILES, 'CLAUDE.md': text })).toEqual([]);
  });

  it('looks at the nearest heading only', () => {
    const text = `## Planned\n\nMore.\n\n## Layout\n\nWhat is where, and why.\n\n${TREE}`;
    expect(audited({ ...TREE_FILES, 'CLAUDE.md': text })).toEqual(['MEM-32 info CLAUDE.md:13']);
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

  it('is not quiet for an AGENTS.md that only points at CLAUDE.md, of which MEM-09 says nothing', () => {
    const files = { 'CLAUDE.md': 'Use tabs.\n', 'AGENTS.md': 'See CLAUDE.md and README.md.\n' };
    expect(audited({ ...SCRIPTS, ...files })).toEqual(['MEM-34 info CLAUDE.md:-']);
  });

  it.each(['Run `npm run dev` to start.', 'Run `npm run build:web` first.', 'Handlers are in `src/api`.'])(
    'is not quiet for %s',
    (text) => {
      const manifest = '{"scripts":{"test":"vitest","dev":"vite","build:web":"vite build"}}';
      expect(audited({ 'CLAUDE.md': `${text}\n`, 'package.json': manifest })).toEqual([
        'MEM-34 info CLAUDE.md:-',
      ]);
    },
  );

  it.each([
    'Before you finish run `./scripts/check.sh`.',
    'Run `scripts/test.sh` after each change.',
    'Run `bin/ci` after each change.',
    'Run `npm run ci` before you commit.',
    'Run npm run validate before you commit.',
    'Run `pnpm preflight` before you commit.',
    'Run the `validate` script before you commit.',
    'Run `npm t` before you commit.',
    'Run `node --test` before you commit.',
    'Run `bundle exec rspec` before you commit.',
    'The commands to run are in [the guide](CONTRIBUTING.md).',
  ])('says nothing of %s', (text) => {
    const manifest = '{"scripts":{"test":"vitest","ci":"x","validate":"x","preflight":"x"}}';
    const files = {
      'package.json': manifest,
      'CONTRIBUTING.md': 'x\n',
      'scripts/check.sh': '',
      'scripts/test.sh': '',
      'bin/ci': '',
    };
    const rows = audited({ ...files, 'CLAUDE.md': `${text}\n` });
    expect(rows.filter((row) => row.startsWith('MEM-34'))).toEqual([]);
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
      'a hook that may add text at the start of a session',
      {
        'CLAUDE.md': '# React\n\nThe compiler has its own instructions.\n',
        '.claude/instructions.md': 'Run `yarn test` first.\n',
        '.claude/settings.json':
          '{"hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"cat .claude/instructions.md"}]}]}}',
      },
    ],
    [
      'an AGENTS.md that names it and does not load, which MEM-09 reports',
      { 'CLAUDE.md': 'See [AGENTS.md](./AGENTS.md).\n', 'AGENTS.md': 'Run `npm test`.\n' },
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
    const rules = readdirSync(path.join(root, '.claude/rules'), { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.md'))
      .map((name) => `.claude/rules/${name}`);
    const own = ['CLAUDE.md', 'AGENTS.md', ...rules, '.claude/settings.json', 'package.json'].map(
      (name) => [name, readFileSync(path.join(root, name), 'utf8')] as const,
    );
    const found = auditAt(realTemp(Object.fromEntries(own)));
    expect(found.filter(({ id }) => id >= 'MEM-32')).toEqual([]);
  });
});
