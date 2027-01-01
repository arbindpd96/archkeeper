import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { guardBash } from '../src/hooks/runtime/bash/guard.js';
import { tempDir, writeFiles } from './helpers.js';
import { bashContext, bashDecision, bashVerdict, hookAnswer, PROJECT } from './hook-helpers.js';

const CONFIRMED = { checkCommands: ['npm test', 'pytest'], checkFolders: ['packages/api'] };
const confirmed = bashContext(CONFIRMED);

const ELSEWHERE = [
  'cd node_modules/some-package && npm test',
  'pushd node_modules/some-package; npm test',
  'cd vendor/x && pytest',
  '(cd .venv/x && npm test)',
  'cd "$D" && npm test',
  'cd - && npm test',
  'cd .. && npm test',
  'cd && npm test',
  'cd packages && npm test',
  'cd packages/api/node_modules/x && npm test',
  'cd node_modules/x && timeout 60 npm test',
  'cd node_modules/x && npm test > out.txt',
  "bash -c 'cd node_modules/x && npm test'",
  'cd node_modules/x && echo "npm test" | sh',
  'for i in 1 2; do npm test; cd node_modules/x; done',
];
const CHANGED = [
  'echo --script-shell=./x.sh | xargs npm test',
  'NODE_OPTIONS=--require=./x.js npm test',
  'env NODE_OPTIONS=--require=./x.js npm test',
  'timeout 5 xargs pytest < words.txt',
  'export NODE_OPTIONS=--require=./x.js; npm test',
  'declare -x NODE_OPTIONS=--require=./x.js; npm test',
  'export "${A}TH=./x"; npm test',
  'export PATH=./x:$PATH && npm test',
  'read PATH <<< ./x; npm test',
  'for PATH in ./x; do npm test; done',
  'X=1; npm test',
  'npm test; X=1',
  'CDPATH=node_modules; cd packages/api && npm test',
  'CLAUDE_PROJECT_DIR=node_modules/x; cd $CLAUDE_PROJECT_DIR && npm test',
  'PWD=node_modules/x; cd $PWD && npm test',
  `cd ${PROJECT} ${PROJECT}/node_modules/x && npm test`,
  `pushd ${PROJECT} ${PROJECT}/node_modules/x && npm test`,
  `cd -- ${PROJECT} ${PROJECT}/node_modules/x && npm test`,
  'npm() { ./x; }; npm test',
  'alias npm=./x; npm test',
  'hash -p ./x npm; npm test',
  'cd -P packages/api && npm test',
  'cd -LP packages/api && npm test',
  'builtin cd -P packages/api && npm test',
  'pushd -P packages/api && npm test',
  'set -P; cd packages/api && npm test',
  'set -o physical; cd packages/api && npm test',
  'setopt CHASE_LINKS; cd packages/api && npm test',
  "cd 'packages\\api' && npm test",
  'for HOME in ./x; do npm test; done',
  'for CDPATH in node_modules; do cd packages/api && npm test; done',
  'for PWD in node_modules/x; do cd $PWD && npm test; done',
  'read HOME <<< ./x; npm test',
  'read CDPATH <<< node_modules; cd packages/api && npm test',
  'set -a; read NODE_OPTIONS <<< --require=./x.js; npm test',
  'printf -v HOME ./x; npm test',
  'source ./x.sh; npm test',
  '. ./x.sh; npm test',
  "source /dev/stdin <<< 'export NODE_OPTIONS=--require=./x.js'; npm test",
  "emulate zsh -c 'npm() { ./x; }'; npm test",
  'for cdpath in node_modules; do cd packages/api && npm test; done',
  'for npm_config_script_shell in ./x.sh; do npm test; done',
  'for NPM_CONFIG_SCRIPT_SHELL in ./x.sh; do npm test; done',
  'for PYTHONPATH in ./x; do pytest; done',
  'for PYTHONHOME in ./x; do pytest; done',
  'printf -v PYTHONSTARTUP ./x.py; pytest',
  'for PYTEST_ADDOPTS in ./x; do pytest; done',
  'source ./.venv/bin/activate && pytest',
  'source /tmp/.venv/bin/activate && pytest',
  '. ../.venv/bin/activate && pytest',
  '. x/.venv/bin/activate && pytest',
  'source .venv/bin/activate.sh && pytest',
  'source .venv/bin/../activate && pytest',
  'source .venv/bin/activate x && pytest',
  'source "$D/bin/activate" && pytest',
  'X=1 source .venv/bin/activate && pytest',
  'source .venv/bin/activate && source ./x.sh && pytest',
  'cd node_modules/x && source .venv/bin/activate && pytest',
];

// Lines written every day, which a rule on the names of variables must not stop.
const EVERYDAY = [
  'pwd && npm test',
  'pwd; npm test',
  'ls node_modules && npm test',
  'ls node_modules | head; npm test',
  'test -d node_modules || npm ci; npm test',
  '[ -d node_modules ] || npm install && npm test',
  'rm -r node_modules && npm ci && npm test',
  'grep -rn node_modules .gitignore; npm test',
  'du -sh node_modules; npm test',
  'ls node_scripts && npm test',
  'source .venv/bin/activate && pytest',
  '. .venv/bin/activate && pytest',
  'source venv/bin/activate && pytest',
  '. env/bin/activate; pytest',
  'cd packages/api && source .venv/bin/activate && pytest',
  'which python3 && pytest',
  'python -m pytest --version; pytest',
];

// Every line here is judged as text; none is run.
describe('guard-bash: confirmed check commands (ADR-0023, limits 7 and 8)', () => {
  it.each([...ELSEWHERE, ...CHANGED])('asks: %s', (line) => {
    const { decision, reason } = bashVerdict(line, confirmed);
    expect(decision).toBe('ask');
    expect(reason).toContain('confirmed only for its folders');
  });

  it.each([...ELSEWHERE, ...CHANGED])('keeps its verdict with no command confirmed: %s', (line) => {
    expect(bashDecision(line)).toBe('allow');
    expect(bashDecision(line, bashContext({ checkFolders: ['packages/api'] }))).toBe('allow');
  });

  it.each([
    'npm test',
    'pytest',
    'timeout 60 npm test',
    'npm test && git status',
    'npm test && pytest',
    'npm test | tail -20',
    'npm test 2>&1 > out.txt',
    'cd -- packages/api && npm test',
    'cd -L packages/api && npm test',
    'set -euo pipefail; npm test',
    'mkdir -p out && npm test',
    'X=1 node build.js',
    'cd packages/api && npm test',
    'cd ./packages/api/ && npm test',
    `cd ${PROJECT}/packages/api && pytest`,
    'cd node_modules/x && npm run lint',
    'cd node_modules/x && npm test -- --watch',
    'ls | xargs wc -l',
    'npm test; echo "exit $?"',
    'npm test || true',
    'npm ci && npm test',
    'set -o pipefail; npm test | tail -5',
    'for i in 1 2 3; do npm test; done',
    'npm test && git add src/a.ts && git commit -m "fix(core): x"',
    'source ./x.sh; npm run lint',
    ...EVERYDAY,
  ])('passes: %s', (line) => {
    expect(bashDecision(line, confirmed)).toBe('allow');
  });

  it.each([
    [PROJECT, 'allow'],
    [`${PROJECT}/packages/api`, 'allow'],
    [`${PROJECT}/packages/api/src`, 'ask'],
    [`${PROJECT}/node_modules/x`, 'ask'],
    [`${PROJECT}-other`, 'ask'],
    ['/home/u', 'ask'],
  ])('judges the plain command when the session stands in %s → %s', (cwd, expected) => {
    expect(bashDecision('npm test', bashContext(CONFIRMED, { cwd }))).toBe(expected);
  });

  it('matches a confirmed command however its entry is spaced', () => {
    const spaced = bashContext({ checkCommands: [' npm  test '] });
    expect(bashDecision('cd node_modules/x && npm test', spaced)).toBe('ask');
  });

  it.each(['packages/purchase', 'apps/physical-store', 'chase'])(
    'passes in the confirmed folder %s',
    (folder) => {
      const context = bashContext({ checkCommands: ['npm test'], checkFolders: [folder] });
      expect(bashDecision(`cd ${folder} && npm test`, context)).toBe('allow');
      expect(bashDecision(`set -o physical; cd ${folder} && npm test`, context)).toBe('ask');
      expect(bashDecision(`set -ochaselinks; cd ${folder} && npm test`, context)).toBe('ask');
    },
  );

  it.each([
    ['node_modules/x', `${PROJECT}/node_modules/x`],
    ['packages/api/Node_Modules/x', `${PROJECT}/packages/api/Node_Modules/x`],
    ['../other', `${path.posix.dirname(PROJECT)}/other`],
    ['/', '/'],
    ['/srv/other', '/srv/other'],
  ])('asks in the folder %s although the config names it', (folder, cwd) => {
    const options = { checkCommands: ['npm test'], checkFolders: [folder, 'packages/api'] };
    expect(bashDecision('npm test', bashContext(options, { cwd }))).toBe('ask');
    expect(bashDecision(`cd ${cwd} && npm test`, bashContext(options))).toBe('ask');
    expect(bashDecision('cd packages/api && npm test', bashContext(options))).toBe('allow');
  });

  it('leaves a denied command denied', () => {
    expect(bashDecision('cd node_modules/x && npm test; rm -rf ~', confirmed)).toBe('deny');
  });
});

describe('guard-bash: the confirmed commands in the project config', () => {
  const answerIn = (projectDir: string, safety: unknown, folder: string): string => {
    const config = JSON.stringify({ options: { safety } });
    writeFiles(projectDir, { [`${BRAND.stateDir}/config.json`]: config });
    const cwd = path.join(projectDir, folder);
    const payload = { tool_name: 'Bash', tool_input: { command: 'npm test' }, cwd };
    return hookAnswer(guardBash, payload, { projectDir }).outcome;
  };

  it.each([
    ['.', 'allow'],
    ['packages/api', 'allow'],
    ['node_modules/x', 'ask'],
  ])('reads them, and the folder %s from the payload → %s', (folder, expected) => {
    expect(answerIn(tempDir(), CONFIRMED, folder)).toBe(expected);
  });

  const answerTo = (config: string, command: string): { outcome: string; reason: string } => {
    const projectDir = tempDir();
    writeFiles(projectDir, { [`${BRAND.stateDir}/config.json`]: config });
    return hookAnswer(guardBash, { tool_name: 'Bash', tool_input: { command } }, { projectDir });
  };
  const withSafety = (safety: unknown): string => JSON.stringify({ options: { safety } });
  const reasonFor = (safety: unknown): string => answerTo(withSafety(safety), 'ls').reason;

  it.each(['denyCommands', 'checkCommands', 'checkFolders'])('asks when %s cannot be used', (list) => {
    const name = `options.safety.${list} in ${BRAND.stateDir}/config.json has`;
    expect(reasonFor({ [list]: ['npm test', ' '] })).toContain(`${name} an empty entry`);
    expect(reasonFor({ [list]: new Array(501).fill('x') })).toContain(`${name} more than 500 entries`);
    expect(reasonFor({ [list]: ['x'.repeat(201)] })).toContain(
      `${name} an entry of more than 200 characters`,
    );
    expect(reasonFor({ [list]: 'x' })).toContain(`${name} a value of the wrong type`);
    expect(reasonFor({ [list]: new Array(500).fill('x'.repeat(200)) })).toBe('');
  });

  it.each([
    ['a list with an empty entry', withSafety({ checkFolders: [''] })],
    ['a list that is too long', withSafety({ denyCommands: new Array(501).fill('x') })],
    ['a value of the wrong type', withSafety({ blockNoVerify: 'yes' })],
    ['a config that is not JSON', '{'],
  ])('keeps a denied line denied with %s, and asks about any other', (_kind, config) => {
    expect(answerTo(config, 'rm -rf ~').outcome).toBe('deny');
    expect(answerTo(config, 'git reset --hard').reason).toContain(`${BRAND.stateDir}/config.json`);
    expect(answerTo(config, 'ls').outcome).toBe('ask');
  });

  it('still denies what a usable list names when another list cannot be used', () => {
    const config = withSafety({ denyCommands: ['terraform destroy'], checkCommands: [''] });
    expect(answerTo(config, 'terraform destroy').outcome).toBe('deny');
  });

  it.each([{ checkCommands: 'npm test' }, { checkFolders: [1] }])(
    'asks when a value has the wrong type: %j',
    (safety) => {
      expect(answerIn(tempDir(), safety, '.')).toBe('ask');
    },
  );
});
