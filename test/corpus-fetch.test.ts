import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fetchRepository } from '../scripts/corpus-fetch.mjs';
import { fakeBin, stubEnv, tempDir } from './helpers.js';

const LIMITS = { fetchMb: 5, fetchSeconds: 30, files: 100, checkoutMb: 5 };
const REPOSITORY = { address: 'https://github.com/example/one', commit: 'a'.repeat(40) };

/**
 * Fetches with a stand-in git first on PATH, so no network is needed. It hands `init` to the real git, and runs
 * `script` for the rest, with `command`, the `settings` before it and `real`, which runs the real git with both.
 */
function fetchWith(script: string, limits: Partial<typeof LIMITS> = {}): Promise<string | undefined> {
  const home = tempDir();
  const before = process.env.PATH ?? '';
  const standIn = `#!${process.execPath}
const { spawnSync } = require('node:child_process');
const { writeFileSync } = require('node:fs');
const args = process.argv.slice(2);
const at = args.findIndex((arg, index) => arg !== '-c' && args[index - 1] !== '-c');
const [settings, command] = [args.slice(0, at), args[at]];
const env = { ...process.env, PATH: ${JSON.stringify(before)} };
const real = (rest, input = '') => spawnSync('git', [...settings, ...rest], { env, input, encoding: 'utf8' });
if (command === 'init') process.exit(real(args.slice(at)).status);
${script}
`;
  stubEnv('PATH', `${fakeBin('git', standIn)}${path.delimiter}${before}`);
  const setup = { project: path.join(home, 'one'), home, limits: { ...LIMITS, ...limits } };
  return fetchRepository(REPOSITORY, setup);
}

// Windows starts no script by the name git, so the stand-in cannot take its place there.
describe.skipIf(process.platform === 'win32')('the fetch of one repository', () => {
  // The limit holds for the quick git calls too, so it leaves a busy machine time to start them.
  it('stops a download that takes too long', async () => {
    const problem = await fetchWith('setTimeout(() => {}, 50_000);', { fetchSeconds: 10 });
    expect(problem).toBe('the download took over 10 s');
  });

  it('stops a git that takes too long after the download', async () => {
    const script = "if (command === 'ls-tree') setTimeout(() => {}, 50_000);";
    expect(await fetchWith(script, { fetchSeconds: 10 })).toBe(
      'git could not list its files within the limits',
    );
  });

  it("starts no password helper, not even the user's own", async () => {
    const marker = path.join(tempDir(), 'started');
    const helper = fakeBin('askpass', `#!/bin/sh\necho started > '${marker}'\necho secret\n`);
    stubEnv('SSH_ASKPASS', path.join(helper, 'askpass'));
    const asked = path.join(tempDir(), 'asked');
    const ask = "real(['credential', 'fill'], 'protocol=https\\nhost=example.com\\n\\n').stderr";
    await fetchWith(`if (command === 'fetch') writeFileSync(${JSON.stringify(asked)}, ${ask});`);
    expect(readFileSync(asked, 'utf8')).toContain('could not read Username');
    expect(existsSync(marker)).toBe(false);
  });

  it('tells git to follow no redirect', async () => {
    const answer = path.join(tempDir(), 'answer');
    const ask = "real(['config', '--type=bool', '--get', 'http.followRedirects']).stdout";
    await fetchWith(`if (command === 'fetch') writeFileSync(${JSON.stringify(answer)}, ${ask});`);
    expect(readFileSync(answer, 'utf8')).toBe('false\n');
  });
});
