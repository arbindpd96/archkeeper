import type { Lock } from '../core/lock.js';
import type { RenderTree } from '../core/render.js';
import type { SlashNames } from '../core/slash-names.js';
import type { SlashClash } from '../core/slash-skills.js';
import type { StackProfile } from '../core/stack-profile.js';
import { type LintLeft, settleLint } from './init-lint.js';
import { type ModuleOptOut, optOutsOf, unknownOptOutReports } from './init-opt-out.js';
import type { Settled } from './init-tools.js';
import { initValues } from './init-values.js';
import { renderedTree, treeToWrite } from './kit-tree.js';
import { offeredTree } from './plugin-offer.js';
import { warnProblems } from './reporter.js';
import type { Run } from './run.js';
import { settleSlashNames } from './slash-clashes.js';

/** What the kit writes in a project, before a command plans how. */
export interface RenderedProject {
  readonly tree: RenderTree;
  readonly slashClashes: readonly SlashClash[];
  readonly modules: readonly string[];
  readonly optOuts: readonly ModuleOptOut[];
  readonly lintLeft: readonly LintLeft[];
}

/** What rendering reads of the project as it is. */
interface ProjectNow {
  readonly profile: StackProfile;
  readonly lock: Lock | undefined;
  /** Every readable side of the lock, where the caller has read them already. */
  readonly locks?: readonly Lock[];
  /** The one file a person asks to have back. */
  readonly restore?: string | undefined;
}

/** Renders the settled modules for a project, and warns of what it leaves out on the way. */
export function renderProject(
  run: Run,
  { next, stack, tools, options, resolution }: Settled,
  { profile, lock, locks, restore }: ProjectNow,
): RenderedProject {
  const { rootReal, brand } = run;
  const kits = resolution.modules;
  warnProblems(run.asking.report, unknownOptOutReports(kits, options, brand));
  const { skills } = next.config;
  const values = initValues(run, profile, stack, { kits, lock, skills });
  const render = (slash: SlashNames): RenderTree =>
    renderedTree(kits, { stack, options, tools, values, slash }, skills, brand);
  const named = settleSlashNames(run, render, { locks, restore });
  const lint = settleLint(rootReal, profile, lock, named.tree);
  return {
    tree: offeredTree(run, treeToWrite(run, lint.tree), next.config),
    slashClashes: named.clashes,
    modules: kits.map((kit) => kit.manifest.id),
    optOuts: optOutsOf(kits, options, brand),
    lintLeft: lint.left,
  };
}
