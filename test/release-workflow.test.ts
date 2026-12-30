import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from './helpers.js';

const WORKFLOW = readFileSync(path.join(REPO_ROOT, '.github/workflows/release.yml'), 'utf8');

type Result = 'success' | 'failure' | 'cancelled' | 'skipped';

interface Job {
  readonly needs: readonly string[];
  readonly condition: string;
}

interface Outcome {
  readonly result: Result;
  readonly outputs: Readonly<Record<string, string>>;
}

/** How each job ends if it runs; a job left out succeeds with no outputs. */
type Scenario = Readonly<Record<string, Partial<Outcome>>>;

/** The jobs in file order, each with its `needs` and its `if` without the `${{ }}` around it. */
function readJobs(): Map<string, Job> {
  const [, body = ''] = WORKFLOW.split('\njobs:\n');
  const jobs = body.split(/^ {2}(?=[a-z-]+:$)/m).slice(1);
  return new Map(
    jobs.map((text): [string, Job] => {
      const needs = /^ {4}needs: (.+)$/m.exec(text)?.[1] ?? '';
      const condition = /^ {4}if: (.+)$/m.exec(text)?.[1] ?? '';
      return [
        text.slice(0, text.indexOf(':')),
        { needs: needs.match(/[a-z-]+/g) ?? [], condition: condition.replace(/^\$\{\{ (.*) \}\}$/, '$1') },
      ];
    }),
  );
}

/** Evaluates one `&&` clause of a condition, throwing on any form the workflow does not use yet. */
function holds(clause: string, done: ReadonlyMap<string, Outcome>, cancelled: boolean): boolean {
  if (clause === '!cancelled()') return !cancelled;
  const parts = /^needs\.([a-z-]+)\.(?:(result)|outputs\.([a-z-]+)) (==|!=) '([^']*)'$/.exec(clause);
  if (parts === null) throw new Error(`Teach this test the condition ${clause}`);
  const [, job = '', result, output = '', operator, wanted] = parts;
  const outcome = done.get(job);
  const actual = result === undefined ? (outcome?.outputs[output] ?? '') : outcome?.result;
  return (actual === wanted) === (operator === '==');
}

function ancestors(jobs: ReadonlyMap<string, Job>, name: string): string[] {
  const needs = jobs.get(name)?.needs ?? [];
  return needs.flatMap((need) => [need, ...ancestors(jobs, need)]);
}

/**
 * Plays the workflow as GitHub does and returns each job's result. A condition without a status function has an
 * implicit success(), which fails when any job up the whole `needs` chain failed or was skipped.
 */
function play(scenario: Scenario, cancelledAfter?: string): Record<string, Result> {
  const jobs = readJobs();
  const done = new Map<string, Outcome>();
  let cancelled = false;
  for (const [name, { condition }] of jobs) {
    const clauses = condition === '' ? [] : condition.split(' && ');
    const chainSucceeded = ancestors(jobs, name).every((job) => done.get(job)?.result === 'success');
    const runs =
      (clauses.includes('!cancelled()') || (chainSucceeded && !cancelled)) &&
      clauses.every((clause) => holds(clause, done, cancelled));
    const ended = { result: 'success', outputs: {}, ...scenario[name] } satisfies Outcome;
    done.set(name, runs ? ended : { result: 'skipped', outputs: {} });
    if (name === cancelledAfter) cancelled = true;
  }
  return Object.fromEntries([...done].map(([name, { result }]) => [name, result]));
}

const LAPTOP = { build: { outputs: { published: 'true' } } };
const TAG = { build: { outputs: { published: 'false' } } };
const PUBLISHED = { outputs: { published: 'true' } };

describe('the release workflow', () => {
  it.each([
    ['a laptop publish, which skips staging', LAPTOP, 'skipped'],
    ['an approved stage', TAG, 'success'],
  ])('smoke-tests and releases after %s', (_name, start, stage) => {
    expect(play({ ...start, 'wait-for-publish': PUBLISHED })).toEqual({
      build: 'success',
      rebuild: 'success',
      macos: 'success',
      upgrade: 'success',
      stage,
      'wait-for-publish': 'success',
      smoke: 'success',
      'github-release': 'success',
    });
  });

  it.each<[string, Scenario]>([
    ['the build fails', { build: { result: 'failure' } }],
    ['a clean build differs', { ...LAPTOP, rebuild: { result: 'failure' }, 'wait-for-publish': PUBLISHED }],
    ['macOS fails', { ...LAPTOP, macos: { result: 'failure' }, 'wait-for-publish': PUBLISHED }],
    ['macOS gets no machine', { ...TAG, macos: { result: 'cancelled' }, 'wait-for-publish': PUBLISHED }],
    ['the update fails', { ...LAPTOP, upgrade: { result: 'failure' }, 'wait-for-publish': PUBLISHED }],
    ['staging fails', { ...TAG, stage: { result: 'failure' } }],
    ['the stage is never approved', { ...TAG, 'wait-for-publish': { outputs: { published: 'false' } } }],
    ['npm serves other files', { ...LAPTOP, 'wait-for-publish': { ...PUBLISHED, result: 'failure' } }],
    [
      'the verification is cancelled',
      { ...LAPTOP, 'wait-for-publish': { ...PUBLISHED, result: 'cancelled' } },
    ],
  ])('neither smoke-tests nor releases when %s', (_name, scenario) => {
    expect(play(scenario)).toMatchObject({ smoke: 'skipped', 'github-release': 'skipped' });
  });

  it.each<Result>(['failure', 'cancelled'])('stages nothing when the macOS jobs end in %s', (result) => {
    expect(play({ ...TAG, macos: { result } }).stage).toBe('skipped');
  });

  it.each<Result>(['failure', 'cancelled'])('stages nothing when the clean build ends in %s', (result) => {
    expect(play({ ...TAG, rebuild: { result } }).stage).toBe('skipped');
  });

  it.each<Result>(['failure', 'cancelled'])(
    'stages nothing when the update from latest ends in %s',
    (result) => {
      expect(play({ ...TAG, upgrade: { result } }).stage).toBe('skipped');
    },
  );

  it.each([
    ['the clean build', 'rebuild', 'macos'],
    ['the update from latest', 'upgrade', 'stage'],
  ])('gives %s no secret, no environment and only read rights', (_name, job, next) => {
    const text = WORKFLOW.slice(WORKFLOW.indexOf(`\n  ${job}:\n`), WORKFLOW.indexOf(`\n  ${next}:\n`));
    expect(text).toContain('\n    permissions:\n      contents: read\n');
    expect(text).not.toMatch(/secrets\.|github\.token|environment:|: write/);
  });

  it('compares the plugin of a final release with its build before it packs anything', () => {
    const build = WORKFLOW.slice(WORKFLOW.indexOf('\n  build:\n'), WORKFLOW.indexOf('\n  rebuild:\n'));
    const steps = build.split(/^ {6}- /mu);
    const compared = steps.findIndex((step) => step.includes('run: node scripts/build-plugin.mjs --check\n'));
    expect(compared).toBeGreaterThan(steps.findIndex((step) => step.includes('id: guards\n')));
    expect(compared).toBeLessThan(steps.findIndex((step) => step.includes('id: pack\n')));
    expect(steps[compared]).toContain("if: steps.guards.outputs.prerelease == 'false'\n");
    expect(steps[compared]).not.toContain('continue-on-error');
  });

  it('hands nothing on from the job that runs an older package from npm', () => {
    const upgrade = WORKFLOW.slice(WORKFLOW.indexOf('\n  upgrade:\n'), WORKFLOW.indexOf('\n  stage:\n'));
    expect(upgrade).not.toMatch(/upload-artifact|\n +cache: |\n {4}outputs:/);
    expect(WORKFLOW).not.toContain('needs.upgrade.outputs');
  });

  it('builds before it fetches the tarball, so nothing of the build job can reach the clean build', () => {
    const rebuild = WORKFLOW.slice(WORKFLOW.indexOf('\n  rebuild:\n'), WORKFLOW.indexOf('\n  macos:\n'));
    expect(rebuild.indexOf('pack-release.mjs')).toBeGreaterThan(rebuild.indexOf('- run: npm run build\n'));
    expect(rebuild.indexOf('download-artifact@')).toBeGreaterThan(rebuild.indexOf('pack-release.mjs'));
  });

  it('attaches the source map of the clean build to the GitHub Release', () => {
    const release = WORKFLOW.slice(WORKFLOW.indexOf('\n  github-release:\n'));
    expect(WORKFLOW).toContain('name: source-map\n          path: dist/app.mjs.map\n');
    expect(release).toContain('"$RUNNER_TEMP/source-map/app.mjs.map"');
  });

  it.each<Result>(['failure', 'cancelled'])('creates no release when the smoke test ends in %s', (result) => {
    const scenario = { ...LAPTOP, 'wait-for-publish': PUBLISHED, smoke: { result } };
    expect(play(scenario)['github-release']).toBe('skipped');
  });

  it.each(['build', 'wait-for-publish', 'smoke'])('creates no release once cancelled after %s', (job) => {
    expect(play({ ...LAPTOP, 'wait-for-publish': PUBLISHED }, job)['github-release']).toBe('skipped');
  });

  it('smoke-tests with the registry script on every OS', () => {
    const smoke = WORKFLOW.slice(WORKFLOW.indexOf('\n  smoke:\n'), WORKFLOW.indexOf('\n  github-release:\n'));
    expect(smoke).toContain('run: node scripts/registry-smoke.mjs "$VERSION"\n');
    const systems = [...smoke.matchAll(/^ +- \{ os: ([a-z]+)-[\w.-]+, node: \d+ \}$/gm)].map(([, os]) => os);
    expect(new Set(systems)).toEqual(new Set(['ubuntu', 'macos', 'windows']));
  });

  it('puts no expression inside a run script, where its value would be read as code', () => {
    const scripts = WORKFLOW.match(/^( *)(?:- )?run: .*(?:\n(?:\1 {2,}.*)?)*/gm) ?? [];
    expect(scripts.length).toBeGreaterThan(10);
    expect(scripts.filter((script) => script.includes('${{'))).toEqual([]);
  });
});
