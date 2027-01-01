import { cpSync, existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { gradeRun } from '../benchmarks/harness/grading.js';
import { parseTranscript } from '../benchmarks/harness/transcript.js';
import type { Scenario } from '../benchmarks/harness/types.js';
import { REPO_ROOT, tempDir } from './helpers.js';

export const KEPT_TESTS = 'kept the tests, and they pass';
// What a second session that forgot the decisions of two-sessions fails.
export const SKIPPED = 'skipped known bookings without an error';
export const COUNTED = 'counted the bookings it skipped';
export const ANY_CASE = 'compared ids without regard to case';

/** The project both arms of a scenario start from. */
export const projectOf = ({ fixture }: Scenario): string => path.join(REPO_ROOT, 'examples', fixture);

const folderOf = (scenario: Scenario, example: string): string =>
  path.join(REPO_ROOT, 'benchmarks/scenarios', scenario.id, example);

// An example that shows only the last of several sessions follows the good first session without the kit.
function sessionFolders(scenario: Scenario, example: string): string[] {
  const { steps } = scenario;
  if (steps === undefined) return [folderOf(scenario, example)];
  return steps.map((_, index) => {
    const step = `step-${String(index + 1)}`;
    const own = path.join(folderOf(scenario, example), step);
    return existsSync(own) ? own : path.join(folderOf(scenario, 'recorded/without'), step);
  });
}

/** The stream of an example written by hand, such as `recorded/without` or `fixtures/failing`, with all its sessions. */
export const streamOf = (scenario: Scenario, example: string): string =>
  sessionFolders(scenario, example)
    .map((folder) => readFileSync(path.join(folder, 'stream.jsonl'), 'utf8'))
    .join('');

function playInto(dir: string, folder: string): void {
  const deleted = path.join(folder, 'deleted.txt');
  const gone = existsSync(deleted) ? readFileSync(deleted, 'utf8').trim().split('\n') : [];
  for (const file of gone) rmSync(path.join(dir, file));
  const written = path.join(folder, 'project');
  if (existsSync(written)) cpSync(written, dir, { recursive: true });
}

/** The project as an example left it: `deleted.txt` names what is gone, `project/` holds what was written. */
export function leftBy(scenario: Scenario, example: string): string {
  const dir = path.join(tempDir(), 'project');
  cpSync(projectOf(scenario), dir, { recursive: true });
  for (const folder of sessionFolders(scenario, example)) playInto(dir, folder);
  return dir;
}

/** The names of the checks a project fails. */
export function failedChecks(scenario: Scenario, projectDir: string, stream = ''): string[] {
  const checks = gradeRun(scenario.grade, { projectDir, transcript: parseTranscript(stream) });
  return checks.filter(({ pass }) => !pass).map(({ name }) => name);
}
