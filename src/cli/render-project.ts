import type { Lock } from '../core/lock.js';
import type { RenderTree } from '../core/render.js';
import type { StackProfile } from '../core/stack-profile.js';
import { type LintLeft, settleLint } from './init-lint.js';
import { type ModuleOptOut, optOutsOf, unknownOptOutReports } from './init-opt-out.js';
import type { Settled } from './init-tools.js';
import { initValues } from './init-values.js';
import { renderedTree, treeToWrite } from './kit-tree.js';
import { offeredTree } from './plugin-offer.js';
import { warnProblems } from './reporter.js';
import type { Run } from './run.js';

/** What the kit writes in a project, before a command plans how. */
export interface RenderedProject {
  readonly tree: RenderTree;
  readonly modules: readonly string[];
  readonly optOuts: readonly ModuleOptOut[];
  readonly lintLeft: readonly LintLeft[];
}

/** Renders the settled modules for a project, and warns of what it leaves out on the way. */
export function renderProject(
  run: Run,
  { next, stack, tools, options, resolution }: Settled,
  { profile, lock }: { readonly profile: StackProfile; readonly lock: Lock | undefined },
): RenderedProject {
  const { rootReal, brand } = run;
  const kits = resolution.modules;
  warnProblems(run.asking.report, unknownOptOutReports(kits, options, brand));
  const { skills } = next.config;
  const values = initValues(run, profile, stack, { kits, lock, skills });
  const rendered = renderedTree(kits, { stack, options, tools, values }, skills, brand);
  const lint = settleLint(rootReal, profile, lock, rendered);
  return {
    tree: offeredTree(run, treeToWrite(run, lint.tree), next.config),
    modules: kits.map((kit) => kit.manifest.id),
    optOuts: optOutsOf(kits, options, brand),
    lintLeft: lint.left,
  };
}
