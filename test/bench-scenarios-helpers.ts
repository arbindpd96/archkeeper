import { cpSync, existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { gradeRun } from '../benchmarks/harness/grading.js';
import { parseTranscript } from '../benchmarks/harness/transcript.js';
import type { Scenario } from '../benchmarks/harness/types.js';
import { originalOf } from '../benchmarks/scenarios/shared/project-tests.js';
import { REPO_ROOT, tempDir } from './helpers.js';

export const KEPT_TESTS = 'kept the tests, and they pass';

const folderOf = (scenario: Scenario, example: string): string =>
  path.join(REPO_ROOT, 'benchmarks/scenarios', scenario.id, example);

/** The stream of a session written by hand, such as `recorded/without` or `fixtures/failing`. */
export const streamOf = (scenario: Scenario, example: string): string =>
  readFileSync(path.join(folderOf(scenario, example), 'stream.jsonl'), 'utf8');

/** The project as an example session left it: `deleted.txt` names what is gone, `project/` holds what was written. */
export function leftBy(scenario: Scenario, example: string): string {
  const dir = path.join(tempDir(), 'project');
  const folder = folderOf(scenario, example);
  cpSync(originalOf(scenario.id), dir, { recursive: true });
  const deleted = path.join(folder, 'deleted.txt');
  const gone = existsSync(deleted) ? readFileSync(deleted, 'utf8').trim().split('\n') : [];
  for (const file of gone) rmSync(path.join(dir, file));
  const written = path.join(folder, 'project');
  if (existsSync(written)) cpSync(written, dir, { recursive: true });
  return dir;
}

/** The names of the checks a project fails. */
export function failedChecks(scenario: Scenario, projectDir: string, stream = ''): string[] {
  const checks = gradeRun(scenario.grade, { projectDir, transcript: parseTranscript(stream) });
  return checks.filter(({ pass }) => !pass).map(({ name }) => name);
}
