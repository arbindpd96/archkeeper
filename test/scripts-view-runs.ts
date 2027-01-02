import type { Programs } from '../src/cli/doctor-programs.js';
import { main } from '../src/cli/main.js';
import { BRAND } from '../src/core/brand.js';
import { fixtureCopy, tempDir, writeFiles } from './helpers.js';
import {
  INFO,
  type InitRan,
  KIT,
  runDoctor,
  runInit,
  runModules,
  runTokens,
  runUninstall,
  runUpdate,
} from './init-helpers.js';
import { withoutFolder } from './install-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

const PROGRAMS: Omit<Programs, 'starter'> = { version: () => '24.15.0', selfTest: () => 0 };
const number = (value: number): object => ({ $type: 'number', $value: value });
const HOOK = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo a' }] }] } };

/** A set-up project whose checks give findings that name a command, and that has tokens to check and to import. */
async function setUp(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  await runInit(dir, ['--yes', '--preset', 'medium']);
  writeFiles(dir, {
    'CLAUDE.local.md': '@/nowhere/outside.md\n\n@docs/gone.md\n',
    '.claude/settings.local.json': '[]\n',
    'docs/design/design.tokens.json': JSON.stringify({ a: number(1) }),
    'export.json': JSON.stringify({ a: number(2), b: number(3) }),
  });
  return dir;
}

async function scanned(folder: string): Promise<Pick<InitRan, 'code' | 'stdout'>> {
  let stdout = '';
  const output = { stdout: (text: string) => void (stdout += text), stderr: () => undefined };
  const places = { cwd: tempDir(), home: tempDir(), interactive: false };
  const code = await main(['inspect', folder, '--json'], {
    ...{ output, readInfo: () => INFO, loadKit: () => KIT, brand: TEST_BRAND, ...places },
  });
  return { code, stdout };
}

/**
 * The exit code and the `--json` line of every command by the names of 0.3.2, `fix` aside, which takes no `--json`.
 * `<dir>` stands for the folder, `<kit>` for the package and `<hash>` for the hash of a kit file, which changes with its text.
 */
export async function jsonRuns(): Promise<string> {
  const fresh = fixtureCopy('ts-app').dir;
  const dir = await setUp();
  writeFiles(fresh, { '.claude/settings.json': JSON.stringify(HOOK) });
  const json = ['--json'];
  const runs: readonly (readonly [name: string, ran: Pick<InitRan, 'code' | 'stdout'>])[] = [
    ['init --dry-run', await runInit(fresh, ['--dry-run', ...json])],
    ['doctor, never set up', await runDoctor(fresh, json, { programs: PROGRAMS })],
    ['inspect', await scanned(fresh)],
    ['doctor', await runDoctor(dir, json, { programs: PROGRAMS })],
    ['doctor of a newer kit', await runDoctor(dir, json, { programs: PROGRAMS, version: '9.0.0' })],
    ['update --dry-run', await runUpdate(dir, ['--dry-run', ...json])],
    ['modules', await runModules(dir, json)],
    ['modules disable', await runModules(dir, ['disable', 'knowledge', '--dry-run', ...json])],
    ['tokens validate', await runTokens(dir, ['validate', ...json])],
    ['tokens import', await runTokens(dir, ['import', 'export.json', '--dry-run', ...json])],
    ['uninstall --dry-run', await runUninstall(dir, ['--dry-run', ...json])],
  ];
  const text = runs.map(([name, { code, stdout }]) => `${name}: exit ${String(code)}\n${stdout}`).join('\n');
  return withoutFolder(withoutFolder(text, dir), fresh)
    .replaceAll(BRAND.npmName, '<kit>')
    .replaceAll(/\b[\da-f]{64}\b/gu, '<hash>');
}
