import type { Brand } from '../core/brand.js';
import type { SkillSource } from '../core/config-schema.js';
import { exactHash } from '../core/hash.js';
import { type KitModule, templatePath } from '../core/loader.js';
import type { Lock } from '../core/lock.js';
import type { Plan } from '../core/plan.js';
import { render } from '../core/render.js';
import { skillCommand } from '../core/skill-delivery.js';
import type { TemplateScope } from '../core/template.js';
import { readTokens } from '../core/tokens/read.js';
import { designValues, EXAMPLE_TOKENS, isEmptyDesign } from '../core/tokens/table.js';
import type { Session } from './context.js';
import { readExistingConfig } from './init-config.js';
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

/** The modules a run installs, the lock the last apply left, and where the skills come from. */
export interface KitState {
  readonly kits: readonly KitModule[];
  readonly lock: Lock | undefined;
  readonly skills: SkillSource;
}

/** The template values of the design-system module, or none while it is off. */
export function projectDesign(
  rootReal: string,
  { kits, lock, skills }: KitState,
  brand: Brand,
): TemplateScope {
  const kit = kits.find(({ manifest }) => manifest.id === DESIGN_MODULE);
  return kit === undefined ? {} : designValues(tokensText(rootReal, kit, lock), brand, skills);
}

/** The step after init or update wrote a table without tokens: how to get the first one. */
export function designSteps(
  { rootReal, brand }: Pick<InitRun, 'rootReal' | 'brand'>,
  { plan, next }: Pick<Planned, 'plan' | 'next'>,
): string[] {
  if (!plan.writes.has(DESIGN_FILE) || !plan.lock.blocks.has(DESIGN_FILE)) return [];
  const state = readConfined(rootReal, TOKENS_FILE, 'the design tokens');
  if (state !== undefined && state.kind !== 'file') return [];
  const file = readTokens(state?.content ?? '{}');
  if (!file.ok || !isEmptyDesign(file)) return [];
  const command = skillCommand('sync-design', next.config.skills, brand);
  // No comma after the example: copied with it, the file would be no JSON.
  const byHand = `by hand, save ${TOKENS_FILE} with one as its whole text, such as ${EXAMPLE_TOKENS} and then run npx ${brand.npmName} update`;
  return [
    `For your first design token, run ${command} in Claude Code with an export of your design tool, or, ${byHand}`,
  ];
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

// Only a table without tokens names the skill, so a broken config stops no other import.
function namedSkills(rootReal: string, text: string, brand: Brand): SkillSource | undefined {
  const file = readTokens(text);
  return file.ok && isEmptyDesign(file) ? readExistingConfig(rootReal, brand)?.config.skills : undefined;
}

/**
 * Plans the token file together with the table made from it, so that one apply writes both and the lock, which keeps
 * the kit version that wrote the rest. Undefined where no table changes, as while the module is off, and `stale`
 * where the user changed the table, which only update merges.
 */
export function renewedTable(
  { context, info, catalog }: Session,
  { rootReal, ours, text }: TokensWrite,
): Plan | 'stale' | undefined {
  const { brand } = context;
  const kit = catalog.modules.get(DESIGN_MODULE);
  const lock = previousLock(rootReal, { name: brand.npmName, version: info.version }, brand);
  const isOn = lock?.modules.includes(DESIGN_MODULE) === true;
  if (kit === undefined || !isOn || !lock.blocks.has(DESIGN_FILE)) return undefined;
  const values = designValues(text, brand, namedSkills(rootReal, text, brand));
  const tree = render([kit], { stack: [], values }, brand);
  const table = new Map([[DESIGN_FILE, tree.get(DESIGN_FILE) ?? []]]);
  const plan = planProject(rootReal, table, { kit: lock.kit, modules: lock.modules, brand });
  if (!plan.writes.has(DESIGN_FILE)) return plan.writes.size === 0 ? undefined : 'stale';
  return {
    ...plan,
    writes: new Map(plan.writes).set(TOKENS_FILE, text),
    expected: new Map(plan.expected).set(TOKENS_FILE, ours === undefined ? null : exactHash(ours)),
  };
}
