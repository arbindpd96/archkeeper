/** The files that decide which tests run on macOS, or what a release runs: a change to one needs a real macOS run. */
const GATE_FILES = new Set([
  '.github/workflows/ci.yml',
  '.github/workflows/platforms.yml',
  '.github/workflows/macos-nightly.yml',
  '.github/workflows/release.yml',
  'scripts/lib.mjs',
  'scripts/macos-mode.mjs',
  'scripts/macos-rules.mjs',
  'scripts/macos-wait.mjs',
]);

/** The macOS jobs of platforms.yml that ci.yml calls, as GitHub names them after the calling job's own name. */
export const MACOS_JOBS = [
  'Test (macos-26-intel, Node 24, part 1/3)',
  'Test (macos-26-intel, Node 24, part 2/3)',
  'Test (macos-26-intel, Node 24, part 3/3)',
  'Install smoke (macos-26-intel)',
  'End-to-end (macos-26-intel, Node 24)',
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

/** A re-run must not lose a failure: the job's last result before `attempt`, no-machine ones aside, if it failed. */
function earlierFailure(executions, attempt) {
  const last = executions
    .filter((job) => job.run_attempt < attempt && job.status === 'completed')
    .toSorted((a, b) => b.run_attempt - a.run_attempt)
    .map((job) => ({ job, verdict: judgeCompleted(job)[0] }))
    .find(({ verdict }) => verdict !== 'no-machine');
  if (last?.verdict !== 'fail') return undefined;
  return [
    'fail',
    `${String(last.job.conclusion)} in attempt ${String(last.job.run_attempt)}, no machine since`,
  ];
}

function judgeExecutions(executions, { attempt, timeUp }) {
  const current = judgeJob(
    executions.find((job) => job.run_attempt === attempt),
    timeUp,
  );
  return current[0] === 'no-machine' ? (earlierFailure(executions, attempt) ?? current) : current;
}

/**
 * Judges the macOS jobs called by `caller` in this `attempt` of a run, from GitHub's list of the jobs of every attempt.
 * Only a job without a machine is excused, once `timeUp` is true also one still waiting for it, and never when it
 * failed the last time it had one; a job that has started is always waited for.
 */
export function judgeMacosJobs(jobs, { caller, attempt, timeUp }) {
  const results = MACOS_JOBS.map((name) => {
    const executions = jobs.filter((job) => job.name === `${caller} / ${name}`);
    const [verdict, detail] = judgeExecutions(executions, { attempt, timeUp });
    return { name, verdict, detail };
  });
  const has = (verdict) => results.some((result) => result.verdict === verdict);
  return { results, state: has('fail') ? 'fail' : has('wait') ? 'wait' : 'pass' };
}
