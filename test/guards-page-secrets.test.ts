import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { builtDecision } from './built-guard.js';
import { REPO_ROOT, tempDir, writeFiles } from './helpers.js';
import { SECRET_SAMPLES } from './secret-samples.js';

const PAGE = readFileSync(path.join(REPO_ROOT, 'docs/guards.md'), 'utf8');
// Put together at run time, so the repository holds no value that looks like a secret.
const RANDOM = ['kR7mQ2xV', '9pLw4TzB', 'n6Hs3YcD'].join('');
const HEX = ['a1b2c3d4e5f60718', '29384a5b6c7d8e9f'].join('');
const TOKEN = `ghp_${'a'.repeat(36)}`;
const OTHER_TOKEN = `ghp_${'b'.repeat(36)}`;
const MARKED = `'${TOKEN}'; // ${BRAND.markerPrefix}:allow-secret`;

const named = (name: string, value = RANDOM): string => `${name} = '${value}'`;

/** The built guard-secrets' answer to a tool call in a project that holds these files. */
function decision(tool: string, input: object, files: Readonly<Record<string, string>> = {}): string {
  const project = tempDir();
  writeFiles(project, files);
  return builtDecision('guard-secrets', { tool, input: { ...input } }, { project, home: tempDir() });
}

const written = (content: string, file_path = 'src/a.ts'): string =>
  decision('Write', { file_path, content });

// Each row: the verdict, words of the page, and the texts a Write would put into an ordinary file.
const TEXTS: readonly (readonly [verdict: string, sentence: string, texts: readonly string[]])[] = [
  [
    'deny',
    'such as a cloud, GitHub, Anthropic, OpenAI, Slack, Stripe, Google or npm key',
    SECRET_SAMPLES.map(([, secret]) => `const value = '${secret}';`),
  ],
  [
    'deny',
    '`API_KEY`, `*_SECRET`, `*_TOKEN`, `*PASSWORD`, `apiKey`, `clientSecret` or `accessToken`',
    ['API_KEY', 'MY_SECRET', 'MY_TOKEN', 'DB_PASSWORD', 'apiKey', 'clientSecret', 'accessToken'].map((name) =>
      named(name),
    ),
  ],
  [
    'deny',
    'needs at least 20 characters (32 for a hex value)',
    [named('API_KEY', RANDOM.slice(0, 20)), named('API_KEY', HEX)],
  ],
  [
    'allow',
    'needs at least 20 characters (32 for a hex value)',
    [named('API_KEY', RANDOM.slice(0, 19)), named('API_KEY', HEX.slice(1))],
  ],
  [
    'allow',
    'a placeholder word such as `example`, `test`, `your` or `here`',
    ['example', 'test', 'your', 'here'].map((word) => named('API_KEY', `${RANDOM}-${word}`)),
  ],
  [
    'allow',
    'names such as `key`, `publicKey`, `integrity` or `checksum`',
    ['key', 'publicKey', 'integrity', 'checksum'].map((name) => named(name)),
  ],
  [
    'allow',
    "a call and a value of words and short numbers pass too, such as `cacheKey = 'user-settings-v2'`",
    [named('cacheKey', 'user-settings-v2'), 'apiKey = readKeyFromTheVault(process.env.STAGE_2)'],
  ],
];

describe('what docs/guards.md says of guard-secrets holds for the built guard', () => {
  it.each(TEXTS)('%s: %s', (verdict, sentence, texts) => {
    expect(PAGE).toContain(sentence);
    expect(texts.filter((text) => written(text) !== verdict)).toEqual([]);
  });

  it('runs before the four tools that write', () => {
    expect(PAGE).toContain('guard-secrets runs before every Write, Edit, MultiEdit and NotebookEdit');
    const edit = { old_string: 'a', new_string: TOKEN };
    expect(written(TOKEN)).toBe('deny');
    expect(decision('Edit', { file_path: 'a.ts', ...edit })).toBe('deny');
    expect(decision('MultiEdit', { file_path: 'a.ts', edits: [edit] })).toBe('deny');
    expect(decision('NotebookEdit', { notebook_path: 'a.ipynb', new_source: TOKEN })).toBe('deny');
  });

  it.each([
    ['ask', 'a `.env`, `.env.*` or `.envrc` file', ['.env', '.env.local', 'a/.envrc']],
    ['allow', 'templates such as `.env.example` aside', ['.env.example']],
    ['ask', '`node_modules/` or `.venv/` at the project root', ['node_modules/a/b.js', '.venv/bin/ruff']],
    [
      'ask',
      'guard-secrets asks before a Write or Edit to the same files',
      [
        ...['.claude/hooks/x.mjs', '.claude/settings.json', '.claude/settings.local.json'],
        `${BRAND.stateDir}/config.json`,
      ],
    ],
  ])('%s before a write to: %s', (verdict, sentence, files) => {
    expect(PAGE).toContain(sentence);
    expect(files.filter((file) => written('a = 1\n', file) !== verdict)).toEqual([]);
  });
});

describe('what docs/guards.md says of an edit holds for the built guard', () => {
  const edited = (content: string, old_string: string, new_string: string): string =>
    decision('Edit', { file_path: 'a.ts', old_string, new_string }, { 'a.ts': content });

  it('asks where only the value on a line changes', () => {
    expect(PAGE).toContain(
      'so it also asks when an edit changes only the value behind a name such as `API_KEY`',
    );
    expect(edited(`${named('API_KEY', 'old')}\n`, 'old', RANDOM)).toBe('ask');
  });

  it('asks nothing when the text to replace is not there, and still stops a secret', () => {
    expect(PAGE).toContain('When the text to replace is not in the file, there is no question');
    expect(edited('a\n', 'b', 'c')).toBe('allow');
    expect(edited('a\n', 'b', TOKEN)).toBe('deny');
  });

  it('asks about a new marked line once', () => {
    expect(PAGE).toContain('you confirm each new marked line once, and later edits that keep the line pass');
    expect(edited('first\n', 'first', MARKED)).toBe('ask');
    expect(edited(`${MARKED}\nfirst\n`, 'first', 'second')).toBe('allow');
    expect(edited(`${MARKED}\n`, MARKED, MARKED.replace(TOKEN, OTHER_TOKEN))).toBe('ask');
  });
});
