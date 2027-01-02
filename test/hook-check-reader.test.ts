import { describe, expect, it } from 'vitest';
import { checkId, checksIn, commitsIn, simpleCommands } from '../src/hooks/runtime/proof/reader.js';
import { timesReference } from './time-limit.js';

/** The checks of a line in short: the kind, with `?` where the line hides the result. */
function found(line: string, extra?: readonly string[]): string {
  return checksIn(line, extra)
    .map(({ kind, own }) => (own ? kind : `${kind}?`))
    .join(' ');
}

describe('a check whose exit code is the line’s', () => {
  it.each([
    ['npm test', 'test'],
    ['npm t', 'test'],
    ['npm run test:unit', 'test'],
    ['npm run test -- cart', 'test'],
    ['npm run check:quick', 'test'],
    ['npm run ci', 'test'],
    ['pnpm lint', 'lint'],
    ['yarn build', 'build'],
    ['make test', 'test'],
    ['npx vitest run', 'test'],
    ['CI=1 pnpm exec vitest run', 'test'],
    ['npx tsc --noEmit', 'types'],
    ['python -m pytest -q', 'test'],
    ['uv run pytest', 'test'],
    ['poetry run mypy src', 'types'],
    ['cargo test', 'test'],
    ['cargo clippy', 'lint'],
    ['go test ./...', 'test'],
    ['go vet ./...', 'types'],
    ['node --test', 'test'],
    ['mvn verify', 'test'],
    ['mvn package', 'build'],
    ['prettier --check .', 'lint'],
    ['ruff check .', 'lint'],
    ['./node_modules/.bin/eslint .', 'lint'],
    [String.raw`'C:\app\node_modules\.bin\vitest.cmd' run`, 'test'],
    ['cd app && npm test', 'test'],
    ['npm run lint && npm run typecheck && npm test', 'lint types test'],
    ['echo y | npm test', 'test'],
  ])('%s: %s', (line, kinds) => {
    expect(found(line)).toBe(kinds);
  });

  it.each(['npm run -s test', 'npm --silent test', 'make -j4 test', 'make CI=1 test'])(
    'looks past an option before the script: %s',
    (line) => {
      expect(found(line)).toBe('test');
    },
  );

  it.each([
    'npm test 2>&1',
    'npm test &> out.txt',
    'npm test >& out.txt',
    'npm test;',
    'npm test\n',
    'npm test # the cart',
  ])('is not hidden by a redirection, a comment or an empty end: %j', (line) => {
    expect(found(line)).toBe('test');
  });
});

describe('a check whose result the line hides', () => {
  it.each([
    'npm test 2>&1 | tail -20',
    'npm test |& tee out.txt',
    'npm test || true',
    'npm test; echo done',
    'npm test\necho done',
    'npm test &',
    'npm test && echo passed || echo failed',
    'npm test && echo passed; git status',
  ])('%j', (line) => {
    expect(found(line)).toBe('test?');
  });
});

/** For each check of a line, whether the line may have passed without it. */
const marked = (line: string): boolean[] => checksIn(line).map(({ fallback }) => fallback);

it('marks a check that runs only when the one before it failed', () => {
  expect(marked('npm run lint || npm test')).toEqual([false, true]);
  expect(marked('ls out ||\n npm test')).toEqual([true]);
  expect(marked('cd app || exit 1; npm test')).toEqual([false]);
  expect(marked('cd app || echo "(none)"; npm test')).toEqual([false]);
  expect(marked('ls out || (cd app && npm test)')).toEqual([true]);
});

it('marks a check in a branch or in a function’s body, and not one after it', () => {
  expect(marked('if [ -d app ]; then\n npm test\nfi\nnpm run lint')).toEqual([true, false]);
  expect(marked('function run {\n npm test\n}\nnpm run lint')).toEqual([true, false]);
  expect(marked('if npm test; then echo ok; fi')).toEqual([false]);
});

describe('a check beside what only a shell can work out', () => {
  it.each([
    ['npm test $(cat list)', 'test'],
    ['npm test `cat list`', 'test'],
    ['DIR=$(git rev-parse --show-toplevel) && npm test', 'test'],
    ['OUT=$(npm test)', ''],
    ['echo "rows: $(wc -l < "a b")" && npm test', 'test'],
    ['diff <(ls a) <(ls b); npm test', 'test'],
    ['npm test <<< yes', 'test'],
    ["cat > a.txt <<'EOF'\nit's (not) npm run lint\nEOF\nnpm test", 'test'],
    ['python3 - <<EOF && npm test\nprint(1)\nEOF', 'test'],
    ['cat <<-A <<B\nnpm run lint\n\tA\n&& npm run lint\nB\nnpm test', 'test'],
    ['git commit -m "$(cat <<\'EOF\'\nsay "npm test && done"\nEOF\n)"', ''],
    ['(cd app && npm test)', 'test'],
    ['(cd app && npm test) 2>&1 | tail', 'test?'],
    ['(npm test; echo done)', 'test?'],
    ['{ npm test; } > out.txt', 'test?'],
    ['for app in a b; do npm test; done', 'test?'],
    ['if npm test; then echo ok; fi', 'test?'],
    ['if ! npm test; then echo no; fi', ''],
    ['! npm test', ''],
  ])('%j: %s', (line, kinds) => {
    expect(found(line)).toBe(kinds);
  });
});

it('knows whether a command follows the check', () => {
  const last = (line: string): boolean[] => checksIn(line).map((check) => check.last);
  expect(last('npm run lint && npm test')).toEqual([false, true]);
  expect(last('npm test && git push')).toEqual([false]);
  expect(last('cd app && npm test;\n')).toEqual([true]);
});

describe('what is no check', () => {
  it.each([
    'npm install',
    'npm ci',
    'bun ci',
    'git diff',
    'ls',
    'echo "npm test"',
    "echo 'a && npm test'",
    'bash -c "echo npm test"',
    'node scripts/demo.js',
    'npm run dev',
    'ruff format .',
    'go run .',
    'grep -rn "test(" src',
    'npx vitest --version',
    'npx tsc --help',
    '# lint && npm test\nls',
    '',
  ])('%j', (line) => {
    expect(checksIn(line)).toEqual([]);
  });

  it.each([
    'npm test <<EOF\nx',
    'run() { npm test; }\nls',
    'run () (npm test)',
    'FILES=(a npm test)',
    'case $x in a) npm test;; esac',
    '(npm test',
    'npm test "src',
    "npm test 'src",
    'npm test \\',
  ])('a line that only a shell can work out: %j', (line) => {
    expect(simpleCommands(line)).toBeUndefined();
    expect(checksIn(line)).toEqual([]);
  });
});

it('counts the project’s own commands as tests, and only whole ones', () => {
  const own = ['node scripts/smoke.js'];
  expect(found('node scripts/smoke.js', own)).toBe('test');
  expect(found('PORT=1 node  scripts/smoke.js && ls', own)).toBe('test');
  expect(found('node scripts/smoke.js --dry', own)).toBe('');
});

describe('the words of a line', () => {
  const words = (line: string): (readonly string[])[] => (simpleCommands(line) ?? []).map((one) => one.words);

  it.each([
    ['a "b c" d\\ e', [['a', 'b c', 'd e']]],
    ['a "say \\"hi\\" && b" c', [['a', 'say "hi" && b', 'c']]],
    ['a "" b', [['a', '', 'b']]],
    ['a x"y"\'z\'', [['a', 'xyz']]],
    ['npm te\\\nst \\\n  -q', [['npm', 'test', '-q']]],
    ['a 2>&1', [['a', '2>&1']]],
    ['a#b #c d', [['a#b']]],
    ['a; b && c', [['a'], ['b'], ['c']]],
  ])('%j', (line, expected) => {
    expect(words(line)).toEqual(expected);
  });
});

describe('a commit', () => {
  it.each([
    'git commit -m x',
    'git add -A && git commit -m "fix: total"',
    'git -C app commit -am x',
    'git commit -m "say \\"hi\\" (now)"',
    'git commit -m "$(cat <<\'EOF\'\nfix: total (again)\nEOF\n)"',
  ])('%j', (line) => {
    expect(commitsIn(line)).toBe(1);
  });

  it.each([
    ['git commit -m x || git commit -m x', 1],
    ['git commit -m x || (git add -A && git commit -m x)', 1],
    ['git commit -m x || git commit -m x || true', 1],
    ['npm test || git commit -m x', 1],
    ['git commit -m a && git commit -m b', 2],
    ['git commit -m a || true; git commit -m b', 2],
    ['git commit -m a; npm test || git commit -m b', 2],
  ])('counts once what stands in for it: %j', (line, count) => {
    expect(commitsIn(line)).toBe(count);
  });

  it.each(['git log --grep commit', 'git show commit', 'echo git commit', 'git status', 'commit'])(
    'is not made by %s',
    (line) => {
      expect(commitsIn(line)).toBe(0);
    },
  );
});

it('gives the same id to the same words alone', () => {
  expect(checkId(['npm', 'test'])).toMatch(/^[0-9a-f]{12}$/);
  expect(checkId(['npm', 'test'])).toBe(checkId(['npm', 'test']));
  expect(checkId(['npm', 'test'])).not.toBe(checkId(['npm test']));
});

it('reads a very long line without getting stuck', () => {
  const lines = [
    `npm test "${'\\a'.repeat(100_000)}`,
    `npm test ${'a;'.repeat(50_000)}`,
    '/'.repeat(200_000),
    `cat ${'<<a '.repeat(50_000)}\n`,
    '$('.repeat(20_000),
    `npm ${'-a '.repeat(50_000)}`,
    `env ${'-u a '.repeat(20_000)}`,
    `mvn ${'a '.repeat(50_000)}`,
    `timeout ${'mise exec a '.repeat(20_000)}`,
    'mise exec a -- '.repeat(20_000),
    `${'('.repeat(50_000)}npm test`,
  ];
  const times = timesReference(() => {
    for (const line of lines) checksIn(line);
  });
  expect(times).toBeLessThan(10);
});

it.each(['if npm test;', 'npm test && ', 'git commit -m a && '])(
  'takes time in step with the length of a line of %j',
  (part) => {
    const taken = (count: number): number =>
      timesReference(() => {
        const line = part.repeat(count);
        checksIn(line);
        commitsIn(line);
      });
    expect(taken(20_000)).toBeLessThan(10);
  },
);
