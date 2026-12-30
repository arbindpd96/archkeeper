import type { Brand } from '../core/brand.js';
import { exactHash } from '../core/hash.js';
import { type KitModule, templatePath } from '../core/loader.js';
import type { Lock } from '../core/lock.js';
import type { Plan } from '../core/plan.js';
import { render } from '../core/render.js';
import type { TemplateScope } from '../core/template.js';
import { readTokens } from '../core/tokens/read.js';
import { designValues } from '../core/tokens/table.js';
import type { Session } from './context.js';
import type { InitRun, Planned } from './init-run.js';
import { planProject, previousLock } from './install.js';
import { readConfined } from './project-files.js';
import { TOKENS_FILE } from './tokens-file.js';

const DESIGN_MODULE = 'design-system';
/** The file whose managed block holds the token table. */
export const DESIGN_FILE = 'docs/design/DESIGN.md';

/** A token file about to be written: its text now, undefined for none, and the new one. */
export interface TokensWrite {
  readonly rootReal: string;
  readonly ours: string | undefined;
  readonly text: string;
}

// The text the token file holds once this run is applied: the module's starting file where the run creates it, and no
// tokens where the user deleted it, which the lock shows (ADR-0014).
function tokensText(rootReal: string, kit: KitModule, lock: Lock | undefined): string {
  const state = readConfined(rootReal, TOKENS_FILE, 'the design tokens');
  if (state !== undefined) return state.kind === 'file' ? state.content : '';
  const isDeleted =
    lock?.files.has(TOKENS_FILE) === true || lock?.removed.some(({ path }) => path === TOKENS_FILE) === true;
  const start = kit.sources.get(templatePath(DESIGN_MODULE, 'design.tokens.json'));
  return isDeleted || start === undefined ? '{}' : start;
}

/** The template values of the design-system module, or none while it is off. */
export function projectDesign(
  rootReal: string,
  kits: readonly KitModule[],
  lock: Lock | undefined,
  brand: Brand,
): TemplateScope {
  const kit = kits.find(({ manifest }) => manifest.id === DESIGN_MODULE);
  return kit === undefined ? {} : designValues(tokensText(rootReal, kit, lock), brand);
}

/** What init and update warn of when the token file cannot be read, since the table they leave holds no token then. */
export function tableWarnings(
  { rootReal, brand }: Pick<InitRun, 'rootReal' | 'brand'>,
  { modules, plan }: Pick<Planned, 'modules' | 'plan'>,
): string[] {
  if (!modules.includes(DESIGN_MODULE) || !plan.lock.blocks.has(DESIGN_FILE)) return [];
  const state = readConfined(rootReal, TOKENS_FILE, 'the design tokens');
  if (state === undefined || (state.kind === 'file' && readTokens(state.content).ok)) return [];
  return [
    `${TOKENS_FILE} cannot be read, so the table in ${DESIGN_FILE} is empty: run ${brand.binName} tokens validate`,
  ];
}

/**
 * Plans the token file together with the table made from it, so that one apply writes both and the lock, which keeps
 * the kit version that wrote the rest. Undefined where no table changes, as in a project without the module, and
 * `stale` where the user changed the table, which only update merges.
 */
export function renewedTable(
  { context, info, catalog }: Session,
  { rootReal, ours, text }: TokensWrite,
): Plan | 'stale' | undefined {
  const { brand } = context;
  const kit = catalog.modules.get(DESIGN_MODULE);
  const lock = previousLock(rootReal, { name: brand.npmName, version: info.version }, brand);
  if (kit === undefined || lock?.blocks.has(DESIGN_FILE) !== true) return undefined;
  const tree = render([kit], { stack: [], values: designValues(text, brand) }, brand);
  const table = new Map([[DESIGN_FILE, tree.get(DESIGN_FILE) ?? []]]);
  const plan = planProject(rootReal, table, { kit: lock.kit, modules: lock.modules, brand });
  if (!plan.writes.has(DESIGN_FILE)) return plan.writes.size === 0 ? undefined : 'stale';
  return {
    ...plan,
    writes: new Map(plan.writes).set(TOKENS_FILE, text),
    expected: new Map(plan.expected).set(TOKENS_FILE, ours === undefined ? null : exactHash(ours)),
  };
}
