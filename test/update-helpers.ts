import { readdirSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import type { Brand } from '../src/core/brand.js';
import { entryHash, findEntry, parseDocument } from '../src/core/json-entries.js';
import { entryKey } from '../src/core/json-keys.js';
import type { Catalog } from '../src/core/loader.js';
import { type CommandReport, reportSchema } from '../src/core/report-schema.js';
import { edit, read, REPO_ROOT } from './helpers.js';
import { kitFrom, standInReader } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

export { edit, read };

/** The report `update --json` prints. */
export type UpdateReport = Extract<CommandReport, { command: 'update' }>;

/** The kit's config, lock and settings paths under the test brand. */
export const CONFIG = `${TEST_BRAND.stateDir}/config.json`;
export const LOCK = `${TEST_BRAND.stateDir}/lock.json`;
export const SETTINGS = '.claude/settings.json';

/** The kit as this repository ships it, with each named kit file changed, as a later kit version would ship it. */
export function kitWith(changes: Readonly<Record<string, (text: string) => string>>): Catalog {
  const read = standInReader(REPO_ROOT);
  return kitFrom((file) => {
    const text = read(file);
    const change = changes[file];
    return text === undefined || change === undefined ? text : change(text);
  });
}

/** The next kit version of these tests: a changed agent-rules block, why skill and guard-bash bundle, and a new rule. */
export const NEXT = {
  version: '1.1.0',
  catalog: kitWith({
    'modules/base/files/agents.md': (text) => text.replace('## Principles', '## Principles for every change'),
    'modules/knowledge/files/skill-why.md': (text) => `${text}\nCite the newest decision first.\n`,
    'dist/hooks/guard-bash.mjs': (text) => `${text}// v2\n`,
    'modules/safety/module.json': (text) =>
      text.replace('"Bash(git push -f:*)"', '"Bash(git push -f:*)", "Bash(git reset --hard:*)"'),
  }),
} as const;

// Gives a module back the Stop hook of its own that `turn` took over.
const withStopHook =
  (name: string, timeout: number) =>
  (text: string): string => {
    const today = JSON.parse(text) as { files: { to: string }[]; retired: string[]; hooks?: object[] };
    const others = today.files.filter(({ to }) => to !== SETTINGS);
    const files = [...others, { to: SETTINGS, strategy: 'json', target: 'project' }];
    const retired = today.retired.filter((file) => !file.endsWith(`/${name}.mjs`));
    const hooks = [...(today.hooks ?? []), { event: 'Stop', script: `dist/hooks/${name}.mjs`, timeout }];
    return JSON.stringify({ ...today, requires: ['base'], files, retired, hooks });
  };

/** The kit before one hook spoke at the end of a turn: each of the three parts had a Stop hook of its own. */
export const OWN_STOP_HOOKS = kitWith({
  'modules/feature-memory/module.json': withStopHook('memory-stop', 10),
  'modules/proof/module.json': withStopHook('proof-stop', 10),
  'modules/stop-check/module.json': withStopHook('stop-check', 600),
});

/** Deletes the kit's base copies, without which update merges nothing and offers its version in a sidecar. */
export function dropBases(dir: string, brand: Brand = TEST_BRAND): void {
  const folder = path.join(dir, brand.stateDir, 'base');
  for (const name of readdirSync(folder)) unlinkSync(path.join(folder, name));
}

/** The matcher of guard-bash's registration in the settings, which another hook's may come before. */
export const GUARD_BASH_MATCHER = /"matcher": "Bash"(?=[^\]]*\/guard-bash\.mjs)/u;

const neverMatching = (text: string): string => text.replace(GUARD_BASH_MATCHER, '"matcher": "Nothing"');

/** Changes the settings, by default so that guard-bash matches nothing, and moves the lock's hash of it along. */
export function disarmGuardBash(dir: string, brand: Brand, change = neverMatching): void {
  edit(dir, SETTINGS, change);
  const key = `hooks.PreToolUse ${brand.hookDir}/guard-bash.mjs`;
  const found = findEntry(parseDocument(SETTINGS, read(dir, SETTINGS)), entryKey(key));
  if (found === undefined) throw new Error('the settings lack guard-bash');
  edit(dir, `${brand.stateDir}/lock.json`, (text) => {
    const lock = JSON.parse(text) as { json: Record<string, Record<string, string>> };
    const owned = { ...lock.json[SETTINGS], [key]: entryHash(found.node) };
    return `${JSON.stringify({ ...lock, json: { ...lock.json, [SETTINGS]: owned } }, null, 2)}\n`;
  });
}

/** Sets top-level config keys and module options, as a user editing the config would; other keys stay. */
export function configure(
  dir: string,
  fields: { readonly modules?: object; readonly options?: Readonly<Record<string, object>> },
): void {
  edit(dir, CONFIG, (text) => {
    const config = JSON.parse(text) as Record<string, unknown>;
    const options = { ...(config.options as object | undefined), ...fields.options };
    return `${JSON.stringify({ ...config, ...fields, options }, null, 2)}\n`;
  });
}

/** The one line `update --json` printed, checked against the schema `schema/report.schema.json` is exported from. */
export function reportOf(stdout: string): UpdateReport {
  const report = reportSchema.parse(JSON.parse(stdout));
  if (report.command !== 'update') throw new Error(`expected an update report, got ${report.command}`);
  return report;
}

/** The report `uninstall --json` prints. */
export type UninstallReport = Extract<CommandReport, { command: 'uninstall' }>;

/** The one line `uninstall --json` printed, checked against the schema `schema/report.schema.json` is exported from. */
export function uninstallReportOf(stdout: string): UninstallReport {
  const report = reportSchema.parse(JSON.parse(stdout));
  if (report.command !== 'uninstall') throw new Error(`expected an uninstall report, got ${report.command}`);
  return report;
}

/** Every operation of a report's plan that changes something, as `kind path entry`. */
export function changesIn(report: UpdateReport): string[] {
  const ops = report.plan.flatMap((row) => row.ops);
  return ops
    .filter((op) => op.kind !== 'skip')
    .map((op) => [op.kind, op.path, ...(op.entry === undefined ? [] : [op.entry])].join(' '));
}
