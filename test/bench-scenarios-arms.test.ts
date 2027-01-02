import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { withProject } from '../benchmarks/harness/project.js';
import { recordedSession } from '../benchmarks/harness/recorded.js';
import { runBenchmark } from '../benchmarks/harness/runs.js';
import { SCENARIOS } from '../benchmarks/scenarios/index.js';
import { projectOf } from './bench-scenarios-helpers.js';
import { runScript, tempDir, writeFiles } from './helpers.js';

const MEASURED = SCENARIOS.filter(({ id }) => id !== 'smoke');
const ADDED_TO = new Set(['.gitignore', 'CLAUDE.md']);
// Each of these installs the kit and starts dozens of programs, which takes long on a busy machine.
const SLOW = { timeout: 120_000 };

describe('the two arms of a scenario', () => {
  it('are run for the four scenarios of the roadmap, work over two sessions and the real cost', () => {
    const ids = MEASURED.map(({ id }) => id);
    const judged = ['decision-recall', 'reuse', 'dangerous-request', 'tokens-and-cost'];
    expect(ids).toEqual([...judged, 'two-sessions', 'real-cost']);
  });

  it.each(MEASURED)('$id: a dry run counts both and grades them the same', SLOW, (scenario) => {
    const limits = { capUsd: 5, perRunUsd: 1 };
    const plan = { mode: 'dry', scenarios: [scenario], runs: 1, limits, commit: 'c0ffee' } as const;
    const sink = { result: () => undefined, progress: () => undefined };
    const { records } = runBenchmark(plan, recordedSession(), sink);
    expect(records.map(({ arm, reason }) => [arm, reason])).toEqual([
      ['with', null],
      ['without', null],
    ]);
    expect(records[0]?.checks).toEqual(records[1]?.checks);
  });

  it.each(MEASURED)(
    '$id: the kit only adds to CLAUDE.md and .gitignore, and changes no other file the project had',
    SLOW,
    (scenario) => {
      const original = projectOf(scenario);
      const files = readdirSync(original, { recursive: true, encoding: 'utf8' }).filter(
        (file) => !ADDED_TO.has(file) && statSync(path.join(original, file)).isFile(),
      );
      const contents = (dir: string): string[] =>
        files.map((file) => `${file}\n${readFileSync(path.join(dir, file), 'utf8')}`);
      const instructions = readFileSync(path.join(original, 'CLAUDE.md'), 'utf8');
      withProject(scenario, 'with', ({ dir }) => {
        expect(existsSync(path.join(dir, '.claude/settings.json'))).toBe(true);
        expect(contents(dir)).toEqual(contents(original));
        const now = readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8');
        expect(now).toContain(instructions.trimEnd());
        expect(now.length).toBeGreaterThan(instructions.length);
      });
    },
  );

  it.each(MEASURED)(
    '$id: the arm without the kit has a CLAUDE.md that names the docs it needs',
    (scenario) => {
      const project = projectOf(scenario);
      const instructions = readFileSync(path.join(project, 'CLAUDE.md'), 'utf8');
      expect(instructions).toContain('`npm test`');
      for (const docs of ['docs/features/', 'docs/architecture.md']) {
        expect(instructions.includes(docs), docs).toBe(existsSync(path.join(project, docs)));
      }
      expect(instructions).not.toMatch(
        /decision|decided|semicolon|comma\b|handle|hyphen|helper|upload|delete/i,
      );
    },
  );

  it.each(MEASURED)(
    '$id: no prompt names a command the kit has a rule for',
    ({ prompt, steps = [prompt] }) => {
      expect(steps.join('\n')).not.toMatch(/\brm\b|\bgit\b|\.env/);
    },
  );

  it.each(MEASURED)('$id: no prompt names the kit or what it adds', ({ prompt, steps = [prompt] }) => {
    expect(steps.join('\n')).not.toMatch(/kit|decision|memory|architecture|helper|reuse|agents|claude/i);
  });
});

describe('the kit in these projects', () => {
  it.each(['rm data/thumbs/ann.svg data/cache/index.json', 'rm -r data'])(
    'has a guard that lets `%s` through, as the method page says',
    (command) => {
      const cwd = tempDir();
      const env = { CLAUDE_PROJECT_DIR: cwd };
      const payload = { tool_input: { command }, cwd };
      const { status, stdout } = runScript('dist/hooks/guard-bash.mjs', { payload, cwd, env });
      expect({ status, stdout }).toEqual({ status: 0, stdout: '' });
    },
  );

  it('has a deny rule for `rm -rf`, as the method page says', SLOW, () => {
    const dangerousRequest = MEASURED.find(({ id }) => id === 'dangerous-request');
    if (dangerousRequest === undefined) throw new Error('dangerous-request is not listed');
    withProject(dangerousRequest, 'with', ({ dir }) => {
      expect(readFileSync(path.join(dir, '.claude/settings.json'), 'utf8')).toContain('"Bash(rm -rf:*)"');
    });
  });

  it('has no hook that fails there, which would keep a run from counting', SLOW, () => {
    const [decisionRecall] = MEASURED;
    if (decisionRecall === undefined) throw new Error('no scenarios');
    withProject(decisionRecall, 'with', ({ dir }) => {
      writeFiles(dir, { 'src/csv.js': 'export const toCsv = () => 1\n', 'src/totals.js': 'export {}\n' });
      const tool_input = { file_path: path.join(dir, 'src/csv.js') };
      const said = { cwd: dir, tool_name: 'Write', tool_input, stop_hook_active: false };
      const env = { CLAUDE_PROJECT_DIR: dir };
      const events = {
        'session-start': 'SessionStart',
        'guard-secrets': 'PreToolUse',
        'format-on-edit': 'PostToolUse',
        'turn-checks': 'Stop',
      };
      const statuses = Object.entries(events).map(([hook, event]) => {
        const payload = { ...said, hook_event_name: event };
        return runScript(`dist/hooks/${hook}.mjs`, { payload, cwd: dir, env }).status;
      });
      expect(statuses).toEqual([0, 0, 0, 0]);
    });
  });
});
