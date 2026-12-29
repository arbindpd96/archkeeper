/** The files that decide which tests run on macOS, or what a release runs: a change to one needs a real macOS run. */
const GATE_FILES = new Set([
  '.github/workflows/ci.yml',
  '.github/workflows/platforms.yml',
  '.github/workflows/macos-nightly.yml',
  '.github/workflows/release.yml',
  'scripts/macos-mode.mjs',
  'scripts/macos-rules.mjs',
  'scripts/macos-wait.mjs',
]);

/** The macOS jobs of platforms.yml, as GitHub names them after the calling job's own name. */
export const MACOS_JOBS = [
  'Test (macos-latest, Node 24)',
  'Install smoke (macos-latest)',
  'End-to-end (macos-latest, Node 24)',
];

/** Says why a pull request must pass on macOS, from what it changes and never from its title or labels, or undefined. */
export function whyMacosIsRequired({ files, versionBefore, versionAfter }) {
  if (versionBefore !== versionAfter) {
    return `it changes the version in package.json from ${String(versionBefore)} to ${String(versionAfter)}, as a release does`;
  }
  const gateFile = files.find((file) => GATE_FILES.has(file));
  return gateFile === undefined
    ? undefined
    : `it changes ${gateFile}, which decides what CI or a release runs`;
}

function judgeCompleted({ conclusion, runner_id: runnerId, steps }) {
  if (conclusion === 'success') return ['pass', 'success'];
  const gotMachine = runnerId > 0 || steps?.length > 0;
  if (conclusion === 'cancelled' && !gotMachine) return ['no-machine', 'cancelled, no machine'];
  return ['fail', String(conclusion)];
}

function judgeJob(job, timeUp) {
  if (job === undefined) return timeUp ? ['fail', 'not in this run'] : ['wait', 'not in this run yet'];
  if (job.status === 'completed') return judgeCompleted(job);
  if (job.status === 'in_progress') return ['wait', 'running'];
  return timeUp ? ['no-machine', 'still waiting for a machine'] : ['wait', 'waiting for a machine'];
}

/**
 * Judges the macOS jobs called by `caller` in GitHub's list of a run's jobs. Only a job that never got a machine is
 * excused, and once `timeUp` is true one still waiting for it; a job that has started is always waited for.
 */
export function judgeMacosJobs(jobs, { caller, timeUp }) {
  const results = MACOS_JOBS.map((name) => {
    const job = jobs.find((candidate) => candidate.name === `${caller} / ${name}`);
    const [verdict, detail] = judgeJob(job, timeUp);
    return { name, verdict, detail };
  });
  const has = (verdict) => results.some((result) => result.verdict === verdict);
  return { results, state: has('fail') ? 'fail' : has('wait') ? 'wait' : 'pass' };
}
