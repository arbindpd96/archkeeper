import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { npxLine } from '../core/command-words.js';
import { configPath } from '../core/config.js';
import { named } from '../core/doctor/fix-text.js';
import type { Found, Install } from '../core/doctor/install.js';
import { UPDATE } from '../core/doctor/kit-fix.js';
import { blobHashes, type Lock } from '../core/lock.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { optedOutEntries } from '../core/opt-out.js';
import { moduleOptions } from '../core/options.js';
import { pendingSidecars } from '../core/plan-summary.js';
import { GUARDS } from '../core/relaxed-rules.js';
import { RETIRED_HINT, RETIRED_MODULES } from '../core/retired-modules.js';
import { repositoryRoot } from '../system/git.js';
import { untrackAdvice } from './agent-notes.js';
import { baseFolder } from './blob-store.js';
import type { Session } from './context.js';
import { baseTexts } from './install.js';
import { isOuterGit } from './outer-repository.js';
import { lstatOrUndefined } from './project-files.js';
import { isReject } from './update-conflicts.js';
import type { UpdatePlanned, UpdateRun } from './update-run.js';
import { gapWords } from './update-warnings.js';

/** INS-06 for each sidecar that waits beside a file of the user's. */
export function sidecarFindings(planned: UpdatePlanned, { state }: Install, run: UpdateRun): Found[] {
  return pendingSidecars(planned.plan, run.brand)
    .filter((file) => state(file) !== undefined)
    .map((file) => ({
      id: 'INS-06',
      severity: 'warn',
      file,
      line: null,
      problem: 'this sidecar is the kit’s version, saved beside yours.',
      why: 'it waits for your review.',
      fix: 'merge what you want into the file beside it, then delete this one.',
    }));
}

/**
 * INS-06 for what an update left to resolve and the next one would not write itself. A file with blocks is memory,
 * which MEM-18 covers with the lines of each conflict.
 */
export function mergeFindings({ plan }: UpdatePlanned, { tree }: Install): Found[] {
  return (plan.conflicts ?? [])
    .filter((file) => !plan.writes.has(file) && tree.get(file)?.[0]?.blockId === undefined)
    .map((file) => {
      const [problem, fix] = isReject(file)
        ? [
            'this file holds kit changes that update could not merge into your edits.',
            'take what you want into the file beside it, then delete this one.',
          ]
        : [
            'an update left a conflict in this file.',
            'keep what you want of each conflict and delete its marker lines.',
          ];
      return {
        id: 'INS-06',
        severity: 'warn',
        file,
        line: null,
        problem,
        why: 'you and the kit changed the same lines.',
        fix,
      };
    });
}

/** INS-07: base copies the lock names that are gone, or hold another text than their name says. */
export function blobFindings(rootReal: string, lock: Lock, run: UpdateRun): Found[] {
  const folder = baseFolder(run.brand);
  const valid = baseTexts(rootReal, run.brand, lock);
  const bad = [...blobHashes(lock)].filter((hash) => !valid.has(hash));
  const broken = bad.find((hash) => lstatOrUndefined(path.join(rootReal, folder, hash)) !== undefined);
  if (bad.length === 0) return [];
  const count = `${String(bad.length)} of the kit's base copies`;
  return [
    {
      id: 'INS-07',
      severity: broken === undefined ? 'warn' : 'error',
      file: broken === undefined ? folder : `${folder}/${broken}`,
      line: null,
      problem: `${count} ${bad.length === 1 ? 'is' : 'are'} missing or not what the name says.`,
      why: 'the kit tells your changes from its own by these copies.',
      fix: `restore it from git, or ${broken === undefined ? '' : 'delete it and '}run ${UPDATE}.`,
    },
  ];
}

/** INS-10: each protection that the project lacks, turns off or changes, and each one its config leaves out. */
export function safetyFindings(planned: UpdatePlanned, { gaps }: Install, run: UpdateRun): Found[] {
  const why = 'a protection that is off for the whole team should be off on purpose.';
  if (!planned.modules.includes(GUARDS)) {
    const file = configPath(run.brand);
    const problem =
      'the config leaves out the safety module, so no kit guard or deny rule protects the project.';
    const fix = 'nothing is required if that is on purpose; else take safety out of modules.remove.';
    return [{ id: 'INS-10', severity: 'info', file, line: null, problem, why, fix }];
  }
  const found = gaps.map((gap): Found => {
    const [problem, fix] = gapWords(gap, run.brand, { settings: 'this file', update: UPDATE });
    const isShared = gap.why === 'shared';
    const words = {
      problem: `${problem}.`,
      why: isShared ? 'a later fix to how the kit registers the guard would not reach that group.' : why,
      fix: `${fix}.`,
    };
    const severity = isShared ? 'info' : 'warn';
    return { id: 'INS-10', severity, file: SETTINGS_FILE, line: null, ...words };
  });
  return [...found, ...optOutFindings(planned, run, why)];
}

/** What optOut leaves out is off for the whole team too, by a line of the config that a commit can add. */
function optOutFindings(planned: UpdatePlanned, run: UpdateRun, why: string): Found[] {
  const safety = run.session.catalog.modules.get(GUARDS)?.manifest;
  if (safety === undefined) return [];
  const out = optedOutEntries(safety, moduleOptions(planned.options, safety), run.brand);
  if (out.length === 0) return [];
  const problem = `options.safety.optOut leaves out ${named(out.map(({ name }) => name))}.`;
  const fix = `nothing is required if that is on purpose; else take it out of optOut and run ${UPDATE}.`;
  return [{ id: 'INS-10', severity: 'info', file: configPath(run.brand), line: null, problem, why, fix }];
}

/** INS-21: a config from before 0.4.0 whose commands come from the plugin, which has them no longer. */
function commandsGoneFindings({ existing }: UpdatePlanned, file: string): Found[] {
  if (!existing.fromPlugin) return [];
  const problem =
    'this config takes the commands from the Claude Code plugin, which has none of them from version 0.4.0.';
  const why = 'whoever has the newer plugin has no command here, such as /why.';
  const fix = `run ${UPDATE}, which writes the commands into the project, and commit them.`;
  return [{ id: 'INS-21', severity: 'warn', file, line: null, problem, why, fix }];
}

/**
 * What the config still says of a kit before 0.4.0 (ADR-0024).
 * INS-20 is each name in its module lists that is no module any more; INS-21 the commands of the plugin.
 */
export function outdatedConfigFindings(planned: UpdatePlanned, brand: Brand): Found[] {
  const file = configPath(brand);
  const names = Object.entries(planned.next.config.modules).flatMap(([list, ids]) =>
    ids
      .filter((id) => RETIRED_MODULES.has(id))
      .map((id) => ({
        id: 'INS-20',
        severity: 'info' as const,
        file,
        line: null,
        problem: `modules.${list} names ${id}, which is no module any more and does nothing.`,
        why: `${RETIRED_HINT}.`,
        fix: `run ${npxLine('parts', 'off', id)}, which takes the name out.`,
      })),
  );
  return [...names, ...commandsGoneFindings(planned, file)];
}

/** INS-14: git keeps what it tracks whatever an ignore file says, and a backup may hold a token. */
export function localFindings({ context }: Session, rootReal: string): Found[] {
  if (repositoryRoot(rootReal) === undefined) return [];
  const file = `${context.brand.stateDir}/local`;
  const tracked = isOuterGit(rootReal) ? undefined : context.trackedFolders(rootReal, [file]);
  if (tracked?.length === 0) return [];
  const unknown = tracked === undefined;
  return [
    {
      id: 'INS-14',
      severity: unknown ? 'info' : 'warn',
      file,
      line: null,
      problem: unknown
        ? 'git did not say whether this folder is committed.'
        : 'git tracks files in this folder, which is for this machine only.',
      why: 'its backups of your files may hold tokens.',
      fix: unknown ? `run git ls-files ${file}.` : `${untrackAdvice(file)}.`,
    },
  ];
}
