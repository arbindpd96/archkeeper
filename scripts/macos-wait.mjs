#!/usr/bin/env node
import { appendFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { exitWith } from './lib.mjs';
import { endedWithoutMachine, judgeMacosJobs } from './macos-rules.mjs';

const USAGE =
  'Usage: node scripts/macos-wait.mjs <name of the calling job> <minutes to wait for a machine>\n' +
  'Reads the jobs of this workflow run and their annotations with GH_TOKEN (actions: read, checks: read).';
const POLL_MS = 30_000;
const REQUEST_TIMEOUT_MS = 20_000;
const FAILED_READS_ALLOWED = 5;

const { GH_TOKEN, GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_STEP_SUMMARY } = process.env;
const [caller, minutes] = [process.argv[2], Number(process.argv[3])];
const attempt = Number(process.env.GITHUB_RUN_ATTEMPT);
if (!caller || !(minutes >= 0) || !GH_TOKEN || !GITHUB_RUN_ID || !(attempt >= 1)) exitWith(USAGE, 2);

async function read(url) {
  const response = await fetch(url, {
    headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${GH_TOKEN}` },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`GitHub answered ${String(response.status)} to ${url}`);
  return response.json();
}

/** Lists the jobs of every attempt, since by default GitHub leaves out a failure that a re-run replaced. */
async function listJobs() {
  const url = `${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}/jobs?filter=all&per_page=100`;
  const listed = [];
  for (let page = 1; ; page += 1) {
    const { total_count: total, jobs } = await read(`${url}&page=${String(page)}`);
    listed.push(...jobs);
    if (listed.length >= total) return listed;
    if (jobs.length === 0) throw new Error(`GitHub listed ${String(listed.length)} of ${String(total)} jobs`);
  }
}

/** Adds what GitHub wrote on each macOS job of this attempt that ended without a machine, which tells who ended it. */
function withAnnotations(jobs) {
  const isAsked = (job) =>
    job.run_attempt === attempt && job.name.startsWith(`${caller} / `) && endedWithoutMachine(job);
  return Promise.all(
    jobs.map(async (job) => {
      if (!isAsked(job)) return job;
      const annotations = await read(`${job.check_run_url}/annotations`);
      return { ...job, annotations: annotations.map(({ message }) => String(message)) };
    }),
  );
}

/** Polls until the jobs are decided. One failed read is retried; too many in a row fail the job. */
async function waitForVerdict() {
  const deadline = Date.now() + minutes * 60_000;
  let failedReads = 0;
  for (;;) {
    try {
      const jobs = await withAnnotations(await listJobs());
      const verdict = judgeMacosJobs(jobs, { caller, attempt, timeUp: Date.now() >= deadline });
      failedReads = 0;
      if (verdict.state !== 'wait') return verdict;
      process.stdout.write(`${verdict.results.map(({ name, detail }) => `${name}: ${detail}`).join('; ')}\n`);
    } catch (error) {
      failedReads += 1;
      if (failedReads > FAILED_READS_ALLOWED) throw error;
      process.stdout.write(`Could not read the jobs, trying again: ${String(error)}\n`);
    }
    await delay(POLL_MS);
  }
}

const { results, state } = await waitForVerdict();
for (const { name, verdict, detail } of results) process.stdout.write(`${verdict} ${name}: ${detail}\n`);
const untested = results
  .filter(({ verdict }) => verdict === 'no-machine')
  .map(({ name, detail }) => `${name}: ${detail}`);
if (untested.length > 0) {
  const message = `Not tested on macOS. ${untested.join('; ')}. The push to main and the nightly run test it there.`;
  process.stdout.write(`::warning title=Not tested on macOS::${message}\n`);
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `${message}\n`);
}
if (state === 'fail') {
  exitWith(
    'macos-wait: a macOS job did not pass, was cancelled by somebody, or is missing from this run. Open it above, then re-run the failed jobs.',
    1,
  );
}
