import { appendFileSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { InspectReport } from '../../src/cli/inspect-report.js';
import { BRAND } from '../../src/core/brand.js';
import { reportSchema } from '../../src/core/report-schema.js';
import { REPO_ROOT } from '../helpers.js';
import { type InstalledKit, logged, Runner } from './kit.js';
import { PRESET_HOOKS, Project } from './project.js';
import { changesBetween, snapshot } from './user-edits.js';

const PRESETS = ['small', 'medium', 'full'] as const;

const work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'kit inspect é ')));
const runner = new Runner(work);
let kit: InstalledKit;

beforeAll(async () => {
  kit = await runner.install((await runner.pack(REPO_ROOT)).tarball, 'kit');
});

afterAll(() => {
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
});

/** Inspects a project from outside it: nothing in it may change, and the kit starts no program and no connection. */
async function inspected({ dir }: Project, log: string): Promise<InspectReport> {
  const before = snapshot(dir);
  const ran = await runner.node(kit.bin, ['inspect', dir, '--json'], { cwd: work, log });
  expect(ran, ran.stderr).toMatchObject({ code: 1, stderr: '' });
  expect(changesBetween(before, snapshot(dir))).toEqual({ added: [], changed: [], removed: [] });
  expect(logged(log)).toEqual([{ kind: 'start', what: kit.bin }]);
  const report = reportSchema.parse(JSON.parse(ran.stdout));
  if (report.command !== 'inspect') throw new Error(`expected an inspect report, got ${report.command}`);
  return report;
}

/** The kit's hook scripts that the report names, each with whether it calls the hook the kit's own. */
function hooksOf({ findings }: InspectReport): [name: string, kit: boolean][] {
  const hooks = findings.filter(({ id }) => id === 'hook-command');
  const named = hooks.map(({ text, kit: own }): [string, boolean] => [
    path.posix.basename(text ?? '', '.mjs'),
    own,
  ]);
  return named.toSorted(([left], [right]) => (left < right ? -1 : 1));
}

describe.concurrent('inspect by the packed kit, on a fresh install (ADR-0020, R7)', () => {
  it.each(PRESETS)(
    "%s: calls each hook the kit's, and none whose script has one byte more",
    async (preset) => {
      const project = new Project(runner, preset, 'ts-app', '');
      const ran = await project.kit(kit, 'init', '--yes', '--preset', preset);
      expect(ran, ran.stderr).toMatchObject({ code: 0, stderr: '' });

      const fresh = await inspected(project, path.join(work, `${preset}-fresh.log`));
      expect(fresh).toMatchObject({ complete: true, startedInside: false });
      expect(hooksOf(fresh)).toEqual(PRESET_HOOKS[preset].map((name) => [name, true]));

      appendFileSync(path.join(project.dir, BRAND.hookDir, 'guard-bash.mjs'), ' ');
      const changed = await inspected(project, path.join(work, `${preset}-changed.log`));
      expect(hooksOf(changed)).toEqual(PRESET_HOOKS[preset].map((name) => [name, name !== 'guard-bash']));
    },
  );
});
