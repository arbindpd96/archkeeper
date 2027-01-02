import type { Brand } from '../core/brand.js';
import { npxLine } from '../core/command-words.js';
import { exactHash } from '../core/hash.js';
import { type KitModule, templatePath } from '../core/loader.js';
import { isRecorded, type Lock } from '../core/lock.js';
import type { Plan } from '../core/plan.js';
import { render } from '../core/render.js';
import type { TemplateScope } from '../core/template.js';
import { readTokens } from '../core/tokens/read.js';
import { designValues, EXAMPLE_TOKENS, isEmptyDesign } from '../core/tokens/table.js';
import type { Session } from './context.js';
import { kitOf, type Planned, type Run } from './run.js';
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

// A missing file that the lock records was deleted by the user, so it has no tokens (ADR-0014).
function tokensText(rootReal: string, kit: KitModule, lock: Lock | undefined): string {
  const state = readConfined(rootReal, TOKENS_FILE, 'the design tokens');
  if (state !== undefined) return state.kind === 'file' ? state.content : '';
  const start = kit.sources.get(templatePath(DESIGN_MODULE, 'design.tokens.json'));
  return isRecorded(lock, TOKENS_FILE) || start === undefined ? '{}' : start;
}

/** The modules a run installs, and the lock the last apply left. */
export interface KitState {
  readonly kits: readonly KitModule[];
  readonly lock: Lock | undefined;
}

/** The template values of the design-system module, or none while it is off. */
export function projectDesign(rootReal: string, { kits, lock }: KitState, brand: Brand): TemplateScope {
  const kit = kits.find(({ manifest }) => manifest.id === DESIGN_MODULE);
  return kit === undefined ? {} : designValues(tokensText(rootReal, kit, lock), brand);
}

/** The step after init or update wrote a table without tokens: how to get the first one. */
export function designSteps(
  { rootReal, brand }: Pick<Run, 'rootReal' | 'brand'>,
  { plan }: Pick<Planned, 'plan'>,
): string[] {
  if (!plan.writes.has(DESIGN_FILE) || !plan.lock.blocks.has(DESIGN_FILE)) return [];
  const state = readConfined(rootReal, TOKENS_FILE, 'the design tokens');
  if (state !== undefined && state.kind !== 'file') return [];
  const file = readTokens(state?.content ?? '{}');
  if (!file.ok || !isEmptyDesign(file)) return [];
  // No comma after the example: copied with it, the file would be no JSON.
  const byHand = `by hand, save ${TOKENS_FILE} with one as its whole text, such as ${EXAMPLE_TOKENS} and then run npx ${brand.npmName} update`;
  return [
    `For your first design token, run /sync-design in Claude Code with an export of your design tool, or, ${byHand}`,
  ];
}

/** What init and update warn of when the token file cannot be read, since the table they leave holds no token then. */
export function tableWarnings(
  { rootReal }: Pick<Run, 'rootReal'>,
  { modules, plan }: Pick<Planned, 'modules' | 'plan'>,
): string[] {
  if (!modules.includes(DESIGN_MODULE) || !plan.lock.blocks.has(DESIGN_FILE)) return [];
  const state = readConfined(rootReal, TOKENS_FILE, 'the design tokens');
  if (state === undefined || (state.kind === 'file' && readTokens(state.content).ok)) return [];
  return [
    `${TOKENS_FILE} cannot be read, so the table in ${DESIGN_FILE} is empty: run ${npxLine('design', 'check')}`,
  ];
}

/**
 * Plans the token file together with the table made from it, so that one apply writes both.
 * Undefined where no table changes, and `stale` where the user changed the table, which only update merges.
 */
export function renewedTable(
  session: Session,
  { rootReal, ours, text }: TokensWrite,
): Plan | 'stale' | undefined {
  const { brand } = session.context;
  const kit = session.catalog.modules.get(DESIGN_MODULE);
  const lock = previousLock(rootReal, kitOf(session), brand);
  const isOn = lock?.modules.includes(DESIGN_MODULE) === true;
  if (kit === undefined || !isOn || !lock.blocks.has(DESIGN_FILE)) return undefined;
  const values = designValues(text, brand);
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
