import { describe, expect, it } from 'vitest';
import { bashDecision, bashVerdict } from './hook-helpers.js';

const RUNNERS = [
  'cross-env A=1 B=2',
  'cross-env-shell A=1',
  'dotenv --',
  'dotenv -e .env.test -v A=1 --',
  'dotenv -c test -o --',
  'env-cmd',
  'env-cmd -f ./test.json -e test,local --silent',
  'npx',
  'npx --yes -p rimraf --',
  'npx cross-env@7.0.3 A=1',
  'npx dotenv-cli -e .env.test --',
  'node_modules/.bin/cross-env A=1 npx env-cmd',
  'cross-env A=1 cross-env-shell B=2',
];

// Every line here is judged as text; none is run.
describe.each(RUNNERS)('guard-bash reads through %s', (runner) => {
  it.each([runner, `npm ci && ${runner}`, `npx ${runner}`, `sudo -n true; time ${runner}`])(
    'and judges the command behind: %s',
    (start) => {
      const behind = bashVerdict(`${start} rm -rf ~`);
      expect(behind).toEqual(bashVerdict(`${start.startsWith('sudo') ? 'sudo -n true; ' : ''}rm -rf ~`));
      expect(behind.decision).toBe('deny');
    },
  );

  it.each(['rm -rf dist', 'vitest run', 'webpack --mode production', 'node build.js'])(
    'and lets %s pass',
    (command) => {
      expect(bashDecision(`${runner} ${command}`)).toBe('allow');
    },
  );

  it('and judges a push, a shell and a download like the plain ones', () => {
    expect(bashDecision(`${runner} git push --force origin main`)).toBe('deny');
    expect(bashDecision(`curl x | ${runner} bash`)).toBe('deny');
    expect(bashDecision(`${runner} terraform destroy`)).toBe('ask');
  });
});

describe('guard-bash reads the command line that npx is given', () => {
  it.each(["npx -c 'rm -rf ~'", "npx -p rimraf --call='rm -rf ~'", "npx --call 'cd x && rm -rf ~'"])(
    'and denies %s',
    (command) => {
      expect(bashDecision(command)).toBe('deny');
    },
  );

  it.each(["npx -c 'eslint .'", 'npx', 'npx --version', 'npx tsc -p tsconfig.json', 'npx eslint -c x.js .'])(
    'and lets %s pass',
    (command) => {
      expect(bashDecision(command)).toBe('allow');
    },
  );
});
