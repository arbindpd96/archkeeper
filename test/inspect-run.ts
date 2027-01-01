import type { CliContext } from '../src/cli/context.js';
import type { InspectReport } from '../src/cli/inspect-report.js';
import { main } from '../src/cli/main.js';
import { BRAND } from '../src/core/brand.js';
import { tempDir } from './helpers.js';
import { INFO, KIT } from './init-helpers.js';

/** What one run of `inspect` printed, and how it ended. */
export interface InspectRan {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs `inspect ...args` in-process, from an empty folder and with an empty home folder unless the test names one. */
export async function runInspect(
  args: readonly string[],
  overrides: Partial<CliContext> = {},
  name = 'inspect',
): Promise<InspectRan> {
  const written = { stdout: '', stderr: '' };
  const code = await main([name, ...args], {
    output: {
      stdout: (text) => {
        written.stdout += text;
      },
      stderr: (text) => {
        written.stderr += text;
      },
    },
    readInfo: () => INFO,
    loadKit: () => KIT,
    brand: BRAND,
    cwd: overrides.cwd ?? tempDir(),
    home: overrides.home ?? tempDir(),
    interactive: false,
    ...overrides,
  });
  return { code, ...written };
}

/** The `--json` report of a folder. */
export async function reportOf(folder: string, overrides: Partial<CliContext> = {}): Promise<InspectReport> {
  const { stdout } = await runInspect([folder, '--json'], overrides);
  return JSON.parse(stdout) as InspectReport;
}
