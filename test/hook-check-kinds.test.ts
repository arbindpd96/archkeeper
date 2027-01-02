import { describe, expect, it } from 'vitest';
import { checksIn } from '../src/hooks/runtime/proof/reader.js';
import { processorTime, timeLimit } from './time-limit.js';

const kindsOf = (line: string): string =>
  checksIn(line)
    .map(({ kind }) => kind)
    .join(' ');

describe('a check behind what may stand before a command', () => {
  it.each([
    ['timeout 60 npm test', 'test'],
    ['timeout -k 5 2m npm test', 'test'],
    ['gtimeout --signal=KILL 90s go test ./...', 'test'],
    ['env CI=1 npm test', 'test'],
    ['env -u FORCE_COLOR GOMAXPROCS=2 go vet ./...', 'types'],
    ['time npm test', 'test'],
    ['command npm test', 'test'],
    ["perl -e 'alarm 90; exec @ARGV' go test ./...", 'test'],
    ['GOOS=windows mise exec -- go build ./...', 'build'],
    ['mise exec go@1.26 -- go test ./...', 'test'],
    ['npx --no-install eslint .', 'lint'],
    ['npx vitest@latest run', 'test'],
    ['npm exec -- vitest run', 'test'],
    ['uv run --frozen pytest', 'test'],
    ['python3 -I -m pytest -q', 'test'],
    ['.venv/bin/python3.12 -m pytest', 'test'],
    ['timeout 300 valgrind --error-exitcode=99 python3 -m pytest', 'test'],
    ['go run example.com/lint/v2/cmd/golangci-lint@v2.1.0 run ./...', 'lint'],
    ['uv run --with pytest-cov --python 3.12 pytest', 'test'],
    ['uvx --from ruff@latest ruff check', 'lint'],
    ['npx -p typescript tsc --noEmit', 'types'],
  ])('%s: %s', (line, kind) => {
    expect(kindsOf(line)).toBe(kind);
  });
});

describe('a script behind an option', () => {
  it.each([
    ['npm --prefix app test', 'test'],
    ['npm --prefix=apps/web run lint', 'lint'],
    ['npm test -w cart', 'test'],
    ['npm -w cart run build', 'build'],
    ['pnpm -w test', 'test'],
    ['pnpm --filter cart test', 'test'],
    ['yarn --cwd app typecheck', 'types'],
    ['make -C app test', 'test'],
    ['make -j 8 clean test', 'test'],
    ['mise run lint:go', 'lint'],
    ['mise run vet', 'types'],
  ])('%s: %s', (line, kind) => {
    expect(kindsOf(line)).toBe(kind);
  });

  it.each([
    ['npm run test:data', 'test'],
    ['npm run test:update', 'test'],
    ['npm run check:deploy', 'test'],
    ['npm run verify-release', 'test'],
    ['npm run build:release', 'build'],
    ['npm run build:clean', 'build'],
    ['make clean build-image', 'build'],
    ['make test-data test', 'test'],
  ])('with a name close to other work, %s: %s', (line, kind) => {
    expect(kindsOf(line)).toBe(kind);
  });
});

describe('a tool with options or more than one goal', () => {
  it.each([
    ['mvn -q test -Dtest=CartTest', 'test'],
    ['./mvnw -B -ntp spotless:apply verify', 'test'],
    ['./gradlew --quiet :app:test', 'test'],
    ['gradle clean build', 'build'],
    ['python manage.py test cart', 'test'],
    ['go -C app test ./...', 'test'],
    ['go test -race -count=1 -run "TestCart|TestUser" ./cart/ -v', 'test'],
    ['cargo +nightly clippy', 'lint'],
    ['uv run ty check', 'types'],
    ['prettier . --check', 'lint'],
    ['ruff format --check .', 'lint'],
    ['golangci-lint run ./...', 'lint'],
    ['npx tsup src --clean', 'build'],
    ['npx jest --verbose', 'test'],
    ['pytest -v --cache-clear', 'test'],
    ['npx vitest run list', 'test'],
  ])('%s: %s', (line, kind) => {
    expect(kindsOf(line)).toBe(kind);
  });
});

it.each([
  'go test -c -o cart.test ./cart',
  "go test -run '^$' -bench . ./cart/",
  'go test ./cart/ -run XXX -bench=Cart',
  'cargo test --no-run',
  'mvn -q verify -DskipTests',
])('is a build and no test when it only compiles the tests: %s', (line) => {
  expect(kindsOf(line)).toBe('build');
});

describe('what only looks like a check', () => {
  it.each([
    'golangci-lint version',
    'pytest --collect-only',
    'npx jest --listTests',
    'make -n test',
    'make all > build.log 2>&1',
    'make all 2> /tmp/test.log',
    'npm --prefix app ci',
    'npm --prefix test install',
    'npm -w test install',
    'uv run ruff format',
    'mvn spotless:apply',
    'gradle tasks',
    'mise run fmt',
    'python -c "import pytest"',
    'pip install pytest',
    'node app.js --test',
    'timeout 60 tail -f test.log',
    'pkill -f vitest',
    'until ! pgrep -f vitest; do sleep 1; done',
    'composer check-platform-reqs',
    'npm run check-updates',
    'make test-data',
    'make test-clean',
    'rake test:prepare',
    'npm run types:generate',
    'npm run ci:deploy',
    'npm run coverage:open',
    'bun run test.ts',
    'uv run --with pytest python seed.py',
    'npx jest --init',
    'npx jest --showConfig',
    'npx jest --clearCache',
    'npx jest -v',
    'npx vitest list',
    'npx vitest init browser',
    'npx tsc --init',
    'npx tsc -v',
    'npx tsc -b --clean',
    'npx eslint --print-config a.js',
    'pytest --fixtures',
    'pytest --markers',
    'tox -l',
    'mypy -V',
    'go test -list . ./...',
    'go test ./... -list=Cart',
    'cargo test -- --list',
    'npx playwright test --list',
    'dotnet test --list-tests',
  ])('%s', (line) => {
    expect(kindsOf(line)).toBe('');
  });
});

it.each([
  ['timeout', '-k '],
  ['env', '-u '],
  ['uv', '--with '],
  ['uv', 'run --with run '],
  ['make', '-j '],
])('reads %s with thousands of %j in linear time', (program, option) => {
  const started = processorTime();
  kindsOf(`${program} ${option.repeat(5000)}x`);
  expect(processorTime() - started).toBeLessThan(timeLimit(1_000));
});
