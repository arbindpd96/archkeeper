import { cpSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { BRAND } from '../../src/core/brand.js';
import { REPO } from './project.js';
import type { Session } from './types.js';

const SCENARIOS = path.join(REPO, 'benchmarks', 'scenarios');

/**
 * Plays a scenario's recorded session instead of starting Claude Code: `recorded/<arm>/project/`, if any, is copied
 * over the project as the files Claude wrote, and `recorded/<arm>/stream.jsonl` is the stream.
 */
export function recordedSession(scenarios: string = SCENARIOS): Session {
  return ({ scenario, arm, project }) => {
    const recorded = path.join(scenarios, scenario.id, 'recorded', arm);
    const written = path.join(recorded, 'project');
    if (existsSync(written)) cpSync(written, project.dir, { recursive: true });
    const stream = readFileSync(path.join(recorded, 'stream.jsonl'), 'utf8');
    return { stream: stream.replaceAll('{{brand.displayName}}', BRAND.displayName) };
  };
}
