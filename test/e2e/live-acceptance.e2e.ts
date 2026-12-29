import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { realTemp, runScript, writeFiles } from '../helpers.js';

const SCRIPT = 'scripts/live-acceptance.mjs';
const MEMORY = 'docs/features/greeting/MEMORY.md';

describe('live-acceptance (#44)', () => {
  it('prepares both projects, and doctor reports in each what the checklist says', () => {
    // Stands in for npm, so the example's tools are not downloaded: no step before Claude Code needs them.
    const work = realTemp({ 'npm-cli.js': '' });
    const env = { npm_execpath: path.join(work, 'npm-cli.js'), TMPDIR: work, TEMP: work, TMP: work };
    const result = runScript(SCRIPT, { env, timeoutMs: 60_000 });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    const live = /cd "(.+)" && claude --permission-mode/.exec(result.stdout)?.[1] ?? '';
    expect(result.stdout).toContain('\n  /new-feature greeting\n');
    expect(readFileSync(path.join(live, 'live-checks.md'), 'utf8')).toContain('# Live checks');
    expect(readFileSync(path.join(`${live} broken`, 'CLAUDE.md'), 'utf8')).toContain('@docs/live/index.md');
  });

  it('replaces only the Next step of the greeting feature', () => {
    const project = realTemp();
    writeFiles(project, {
      [MEMORY]: '## Goal\n\nWave.\n\n## Next step\n\nOld.\n\n## Open questions\n\n- a\n',
    });
    expect(runScript(SCRIPT, { args: ['--next-step'], cwd: project }).status).toBe(0);
    expect(readFileSync(path.join(project, MEMORY), 'utf8')).toMatch(
      /^## Goal\n\nWave\.\n\n## Next step\n\nTeach .+\n\n## Open questions\n\n- a\n$/,
    );
  });

  it('says to start the feature first when there is none', () => {
    const result = runScript(SCRIPT, { args: ['--next-step'], cwd: realTemp() });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Run /new-feature greeting first');
  });
});
