import { describe, expect, it } from 'vitest';
import { bashContext, bashDecision, bashVerdict } from './hook-helpers.js';

const RUNNERS = [
  'cross-env A=1 B=2',
  'cross-env-shell A=1',
  'dotenv --',
  'dotenv -e test.json -v A=1 --',
  'dotenv -c test -o --',
  'env-cmd',
  'env-cmd -f ./test.json -e test,local --silent',
  'npx',
  'npx --yes -p rimraf --',
  'npx cross-env@7.0.3 A=1',
  'npx dotenv-cli -e test.json --',
  'node_modules/.bin/cross-env A=1 npx env-cmd',
  'cross-env A=1 cross-env-shell B=2',
  'wsl',
  'wsl -d Ubuntu-24.04 --',
  'wsl.exe -u root --cd /srv --exec',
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

describe('guard-bash also judges a line with its runner as the program', () => {
  it.each([
    'npx wrangler deploy',
    'npm ci && npx wrangler deploy --env production',
    'dotenv push',
    'env-cmd x',
    "bash -c 'npx wrangler deploy'",
    'alias n=npx; n wrangler deploy',
  ])('and denies what the project lists: %s', (command) => {
    const listed = bashContext({ denyCommands: ['npx wrangler deploy', 'dotenv push', 'env-cmd x'] });
    expect(bashVerdict(command, listed).decision).toBe('deny');
    expect(bashDecision(command)).toBe('allow');
  });

  it.each([
    'npx --prefix packages/db prisma migrate reset',
    'npx --registry https://r.example prisma migrate reset',
    'npx dotenvx run -- prisma migrate reset',
    'npx turbo run x -- prisma migrate reset',
    'npx env-cmd ./test.env prisma migrate reset',
  ])('and asks before the data delete in %s', (command) => {
    expect(bashDecision(command)).toBe('ask');
  });

  it.each([
    'dotenv -e .env -- printenv',
    'npx dotenv-cli -e .env.local -- node a.js',
    'env-cmd -f .env.production next build',
    'npx -e .env x',
  ])('and asks about the .env file in %s', (command) => {
    expect(bashDecision(command)).toBe('ask');
  });
});

describe('guard-bash on wsl', () => {
  it.each([
    "wsl.exe bash -lc 'cd /srv; git reset --hard'",
    'wsl -d Ubuntu-24.04 -- bash -lc $s',
    `wsl bash -c 'd=$(mktemp -d); cd "$d"; find "$d" -depth -delete'`,
  ])('asks: %s', (command) => {
    expect(bashDecision(command)).toBe('ask');
  });

  it.each(['wsl', 'wsl ls -la', 'wsl --list --verbose', 'wsl --shutdown', "wsl bash -lc 'npm test'"])(
    'passes: %s',
    (command) => {
      expect(bashDecision(command)).toBe('allow');
    },
  );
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
