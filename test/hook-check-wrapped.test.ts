import { describe, expect, it } from 'vitest';
import { checksIn } from '../src/hooks/runtime/proof/reader.js';
import { processorTime, timeLimit } from './time-limit.js';

/** The kinds a line checks, each with a `?` where the line's own result does not tell. */
const read = (line: string): string =>
  checksIn(line)
    .map(({ kind, own }) => `${kind}${own ? '' : '?'}`)
    .join(' ');

describe('a check inside another command', () => {
  it.each([
    ['yarn workspace api test', 'test'],
    ['yarn workspace test add left-pad', ''],
    ['npx turbo run test', 'test'],
    ['turbo run build test --filter=api', 'build test'],
    ['turbo run lint test | tail', 'lint? test?'],
    ['turbo run lint --filter test-utils', 'lint'],
    ['npx nx run-many -t lint test -p api', 'lint test'],
    ['npx nx affected -t lint -p test-utils', 'lint'],
    ['npx nx lint test', 'lint'],
    ['make test lint', 'lint test'],
    ['task lint test', 'lint test'],
    ['npm run lint test', 'lint'],
    ['npx nx test api', 'test'],
    ['npx nx run api:test', 'test'],
    ['npx nx run-many -t lint', 'lint'],
    ['npx nx graph', ''],
    ['docker compose exec app pytest', 'test'],
    ['docker compose exec -T -e CI=1 app pytest -q', 'test'],
    ['docker compose -f dev.yml run --rm app npm test', 'test'],
    ['docker-compose exec app pytest', 'test'],
    ['docker exec -it app pytest', 'test'],
    ['docker exec -w /app app bash -c "npm test"', 'test'],
    ['docker run --rm -v "$PWD":/app -w /app node:22 npm test', 'test'],
    ['docker run --rm node:22 npm install jest', ''],
    ['docker exec pytest ls', ''],
    ['docker build -t test .', ''],
    ['docker compose up test', ''],
    ['kubectl exec -n dev api-0 -- pytest', 'test'],
    ['conda run -n app pytest', 'test'],
    ['bash -c "npm test"', 'test'],
    ["bash -lc 'cd api && npm test'", 'test'],
    ["bash -c 'npm test | tail -5'", 'test?'],
    ["bash -c 'npm test' | tail -5", 'test?'],
    ["bash -c 'npm test; echo done'", 'test?'],
    ['echo bash -c "npm test"', ''],
    ['bash scripts/release.sh', ''],
    ['sudo -u app npm test', 'test'],
    ['sudo apt install jest', ''],
    ['xvfb-run -a npm test', 'test'],
    ['dotenv -e .env.test -- npm test', 'test'],
  ])('%s: %s', (line, kind) => {
    expect(read(line)).toBe(kind);
  });
});

describe('a check in a container that only starts', () => {
  it.each([
    ['docker run -d node:22 npm test', 'test?'],
    ['docker run --rm --detach node:22 npm test', 'test?'],
    ['docker run -itd -e CI=1 node:22 npm test', 'test?'],
    ['sudo docker run --name t -d node:22 npm test', 'test?'],
    ['docker compose exec -d app pytest', 'test?'],
    ['docker run -d node:22 bash -c "npm test"', 'test?'],
    ['npm test && docker run -d redis', 'test'],
    ['docker run -d redis && npm test', 'test'],
    ['docker run -e d -w /d node:22 npm test -- -d', 'test'],
  ])('%s: %s', (line, kind) => {
    expect(read(line)).toBe(kind);
  });
});

describe('a check as Windows starts it', () => {
  it.each([
    ['./gradlew.bat test', 'test'],
    ['pytest.bat -q', 'test'],
    ['composer.bat test', 'test'],
    ['winpty npm test', 'test'],
    ['winpty docker exec -it app pytest', 'test'],
    ['cmd /c npm test', 'test?'],
    ['cmd.exe //c "npm test"', 'test?'],
    ['cmd /c ".\\gradlew.bat test"', 'test?'],
    ['cmd /c "npm run lint && npm test"', 'lint? test?'],
    ['powershell -NoProfile -ExecutionPolicy Bypass -Command "npm test"', 'test?'],
    ['PowerShell.exe -command "cd api; npm test"', 'test?'],
    ["pwsh -c 'npm test'", 'test?'],
    ['cmd /c dir', ''],
    ['cmd npm test', ''],
    ['powershell -File test.ps1', ''],
    ['cmd /c', ''],
  ])('%s: %s', (line, kind) => {
    expect(read(line)).toBe(kind);
  });
});

describe('a check before a pipe', () => {
  it.each([
    ['set -o pipefail; npm test 2>&1 | tail -20', 'test'],
    ['set -euo pipefail && cd api && npm test | tee out.txt | tail', 'test'],
    ['set -o pipefail\nnpm test | tail', 'test'],
    ['set -o pipefail; npm test | tail; echo done', 'test?'],
    ['set -o pipefail; npm test | tail || true', 'test?'],
    ['set +o pipefail; npm test | tail', 'test?'],
    ['npm test | tail; set -o pipefail', 'test?'],
    ['echo set -o pipefail; npm test | tail', 'test?'],
  ])('%j: %s', (line, kind) => {
    expect(read(line)).toBe(kind);
  });
});

it.each([
  'docker compose run --rm test',
  'bash scripts/smoke.sh',
  'sh test.sh',
  'sh -c ./smoke',
  'cmd /c smoke.bat',
])('takes %j for a test only where the project names it', (line) => {
  expect(read(line)).toBe('');
  expect(checksIn(line, [line])).toMatchObject([{ kind: 'test', own: true }]);
});

it.each([
  'docker run -d ',
  'docker -d',
  'kubectl exec ',
  'docker exec ',
  'docker run -e ',
  'sudo -u ',
  'bash -c ',
  'npx -y ',
  'cmd /c ',
])('reads thousands of %j in linear time', (words) => {
  const started = processorTime();
  checksIn(`${words.repeat(10_000)}x`);
  expect(processorTime() - started).toBeLessThan(timeLimit(1_000));
});
