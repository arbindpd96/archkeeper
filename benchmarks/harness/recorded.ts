import { cpSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { BRAND } from '../../src/core/brand.js';
import { REPO } from './project.js';
import type { Session } from './types.js';

const SCENARIOS = path.join(REPO, 'benchmarks', 'scenarios');

/**
 * Plays a scenario's recorded session instead of starting Claude Code.
 * `recorded/<arm>/` holds the stream, and in `project/` the files that Claude wrote, if any.
 * A scenario with steps has both for each session, in `recorded/<arm>/step-<n>/`.
 */
export function recordedSession(scenarios: string = SCENARIOS): Session {
  return ({ scenario, arm, project, step }) => {
    const folder = scenario.steps === undefined ? '.' : `step-${String(step)}`;
    const recorded = path.join(scenarios, scenario.id, 'recorded', arm, folder);
    const written = path.join(recorded, 'project');
    if (existsSync(written)) cpSync(written, project.dir, { recursive: true });
    const stream = readFileSync(path.join(recorded, 'stream.jsonl'), 'utf8');
    return { stream: stream.replaceAll('{{brand.displayName}}', BRAND.displayName) };
  };
}
