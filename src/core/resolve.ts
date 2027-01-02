import { BRAND, type Brand } from './brand.js';
import { configPath } from './config.js';
import type { DirectDependencies } from './direct-dependencies.js';
import { type ProblemReport, ResolveError } from './errors.js';
import { installOrder } from './install-order.js';
import type { Catalog, KitModule, Preset } from './loader.js';
import { moduleOptions, type ResolvedOptions } from './options.js';
import { isHelper, partIds } from './parts.js';
import { RETIRED_MODULES } from './retired-modules.js';
import type { Stack } from './schema-parts.js';
import { compareText } from './text.js';
import { stackMismatch, whenMismatch } from './when.js';

/** What to install: a preset adjusted by `add` and `remove`, for a stack, with resolved option values. */
export interface ResolveRequest {
  readonly preset: string;
  readonly stack: readonly Stack[];
  readonly add?: readonly string[];
  readonly remove?: readonly string[];
  readonly options?: ResolvedOptions;
  /** The detected tools of the stacks in effect, one of which a module's `when.tools` needs; none when not given. */
  readonly tools?: readonly string[];
  /** What the project depends on, which decides the framework packs a preset selects; none when not given. */
  readonly dependencies?: DirectDependencies;
  /** What the source files show for the `when.stack` of a module; asked only where `stack` has none of those. */
  readonly sourceStacks?: (id: string) => SourceStacks;
}

/** The stacks that a project's source files are of, and how the reason of a module ends that finds none of its own. */
export interface SourceStacks {
  readonly stacks: readonly Stack[];
  readonly none: string;
}

/** A selected module left out because its `when` does not hold, with the reason for the CLI to show. */
export interface DroppedModule {
  readonly id: string;
  readonly reason: string;
}

/** The modules to install, in install order, and the ones left out. */
export interface Resolution {
  readonly preset: Preset;
  readonly modules: readonly KitModule[];
  readonly dropped: readonly DroppedModule[];
}

/** Why a module was selected: named by the preset or `modules.add`, or required by another module. */
type Origin = { readonly label: string } | { readonly requiredBy: string };

/** The selected modules by id. */
type Selection = ReadonlyMap<string, { readonly kit: KitModule; readonly origin: Origin }>;

type Failure = ProblemReport & { readonly chain: readonly string[] };

interface Context {
  readonly request: ResolveRequest;
  readonly catalog: Catalog;
  readonly configFile: string;
  readonly selected: Map<string, { readonly kit: KitModule; readonly origin: Origin }>;
  /** Requirements that `modules.remove` drops; an error only if the module that needs one is kept. */
  readonly removedRequirements: Failure[];
}

function fail(failure: Failure): never {
  const { chain, problem } = failure;
  const shown = chain.length === 0 ? problem : `${problem}: ${chain.join(' → ')}`;
  throw new ResolveError({ ...failure, problem: shown });
}

function chainOf(id: string, selected: Selection): string[] {
  const chain = [id];
  let origin = selected.get(id)?.origin;
  while (origin !== undefined && 'requiredBy' in origin) {
    chain.unshift(origin.requiredBy);
    origin = selected.get(origin.requiredBy)?.origin;
  }
  if (origin !== undefined) chain.unshift(origin.label);
  return chain;
}

function kitsById(selected: Selection): KitModule[] {
  return [...selected.values()]
    .map(({ kit }) => kit)
    .sort((left, right) => compareText(left.manifest.id, right.manifest.id));
}

function findPreset({ request, catalog, configFile }: Context): Preset {
  const preset = catalog.presets.find((candidate) => candidate.name === request.preset);
  if (preset !== undefined) return preset;
  const names = catalog.presets.map((candidate) => candidate.name).join(', ');
  return fail({
    file: configFile,
    location: 'preset',
    chain: [],
    problem: `${JSON.stringify(request.preset)} is not a preset`,
    hint: `use one of ${names}`,
  });
}

function checkRequestedIds({ request, catalog, configFile }: Context): void {
  const { add = [], remove = [] } = request;
  for (const [list, ids] of Object.entries({ add, remove })) {
    for (const [index, id] of ids.entries()) {
      if (catalog.modules.has(id) || RETIRED_MODULES.has(id)) continue;
      fail({
        file: configFile,
        location: `modules.${list}[${String(index)}]`,
        chain: [],
        problem: `${JSON.stringify(id)} is not a module`,
        hint: `use one of ${partIds(catalog).join(', ')}`,
      });
    }
  }
  for (const [index, id] of remove.entries()) {
    if (!add.includes(id)) continue;
    fail({
      file: configFile,
      location: `modules.remove[${String(index)}]`,
      chain: [],
      problem: `${JSON.stringify(id)} is also in modules.add`,
      hint: 'list it in add or in remove, not both',
    });
  }
}

// A pack for a language or framework the project lacks is not even selected, or init would list each one as left out.
// One that modules.add names needs only its language, since detection cannot see every framework.
function isOtherProjectsPack({ pack }: KitModule, { stack, dependencies }: ResolveRequest): boolean {
  if (pack === undefined) return false;
  const shared = pack.stack.filter((name) => stack.includes(name));
  if (pack.packages === undefined) return shared.length === 0;
  return !pack.packages.some((name) => shared.some((language) => dependencies?.[language].has(name)));
}

// A helper comes only through what needs it, so that it never stays behind alone.
function seedAdded({ request, catalog, selected }: Context): void {
  for (const id of request.add ?? []) {
    const kit = isHelper(id, catalog) ? undefined : catalog.modules.get(id);
    if (kit !== undefined && !selected.has(id)) selected.set(id, { kit, origin: { label: 'modules.add' } });
  }
}

function seed(context: Context, preset: Preset): void {
  const { request, catalog, selected } = context;
  const { remove = [] } = request;
  for (const [id, kit] of catalog.modules) {
    if (isOtherProjectsPack(kit, request)) continue;
    if (kit.manifest.presets.includes(preset.name) && !remove.includes(id)) {
      selected.set(id, { kit, origin: { label: `preset ${preset.name}` } });
    }
  }
  seedAdded(context);
}

/** Selects the module at `index` of what `kit` requires; undefined when that adds none. */
function requireModule(context: Context, kit: KitModule, index: number, id: string): KitModule | undefined {
  const { catalog, configFile, selected, request } = context;
  const chain = [...chainOf(kit.manifest.id, selected), id];
  const required = catalog.modules.get(id);
  if (required === undefined) {
    return fail({
      file: kit.file,
      location: `requires[${String(index)}]`,
      chain,
      problem: `requires "${id}", which is not a module`,
      hint: `fix the id in ${kit.file}, or add modules/${id}/module.json`,
    });
  }
  const removed = isHelper(id, catalog) ? -1 : (request.remove ?? []).indexOf(id);
  if (removed !== -1) {
    context.removedRequirements.push({
      file: configFile,
      location: `modules.remove[${String(removed)}]`,
      chain,
      problem: `removes "${id}", which is required`,
      hint: `keep ${id}, or also remove ${kit.manifest.id}`,
    });
    return undefined;
  }
  if (selected.has(id)) return undefined;
  selected.set(id, { kit: required, origin: { requiredBy: kit.manifest.id } });
  return required;
}

function addRequirements(context: Context): void {
  const queue = kitsById(context.selected);
  // The loop also reaches the modules it adds to the queue.
  for (const kit of queue) {
    for (const [index, id] of kit.manifest.requires.entries()) {
      const added = requireModule(context, kit, index, id);
      if (added !== undefined) queue.push(added);
    }
  }
}

// A project file in the main folder decides the stack, but the code of a language may lie only in a folder below.
function mismatchOf({ manifest }: KitModule, request: ResolveRequest): string | undefined {
  const { when, id } = manifest;
  const { stack, tools = [] } = request;
  const sources = stackMismatch(when, stack) === undefined ? undefined : request.sourceStacks?.(id);
  const all = [...stack, ...(sources?.stacks ?? [])];
  return (
    stackMismatch(when, all, sources?.none) ??
    whenMismatch(when, all, moduleOptions(request.options, manifest), tools)
  );
}

function unmatched({ request, selected }: Context): Map<string, string> {
  const dropped = new Map<string, string>();
  for (const [id, { kit }] of selected) {
    const reason = mismatchOf(kit, request);
    if (reason !== undefined) dropped.set(id, reason);
  }
  return dropped;
}

// A module that requires a left-out module is left out too, until nothing changes.
function dropUnmatched(context: Context): Map<string, string> {
  const dropped = unmatched(context);
  const manifests = kitsById(context.selected).map(({ manifest }) => manifest);
  let changed = true;
  while (changed) {
    changed = false;
    const remaining = manifests.filter(({ id }) => !dropped.has(id));
    for (const { id, requires } of remaining) {
      const missing = requires.find((required) => dropped.has(required));
      if (missing === undefined) continue;
      dropped.set(id, `requires ${missing}, which was left out`);
      changed = true;
    }
  }
  return dropped;
}

// A module added only because a left-out module required it is not needed any more.
function dropOrphans({ catalog, selected }: Context, dropped: Map<string, string>): void {
  const needed = new Set<string>();
  const visit = (id: string): void => {
    if (needed.has(id) || dropped.has(id)) return;
    needed.add(id);
    // The way can lead through a module that modules.remove names, which is not selected.
    for (const required of catalog.modules.get(id)?.manifest.requires ?? []) visit(required);
  };
  for (const [id, { origin }] of selected) {
    if ('label' in origin) visit(id);
  }
  for (const [id, { origin }] of selected) {
    if (needed.has(id) || dropped.has(id) || !('requiredBy' in origin)) continue;
    dropped.set(id, `only left-out modules need it, such as ${origin.requiredBy}`);
  }
}

// A removed requirement matters only for a module that is still installed after the when filtering.
function checkRemovedRequirements(context: Context, kept: ReadonlyMap<string, KitModule>): void {
  const needed = context.removedRequirements.find((failure) => kept.has(failure.chain.at(-2) ?? ''));
  if (needed !== undefined) fail(needed);
}

// The config change that leaves `id` out: the module the preset or modules.add named, and with it `id`.
function leaveOutFix({ selected, request }: Context, id: string): string {
  const [label, root = id] = chainOf(id, selected);
  const named = root === id ? root : `${root}, which needs ${id},`;
  if (label === 'modules.add') return `drop ${named} from modules.add`;
  if ((request.add ?? []).includes(root)) {
    return `drop ${named} from modules.add and list it in modules.remove`;
  }
  return `list ${named} in modules.remove`;
}

function conflictHint(context: Context, id: string, other: string): string {
  const root = chainOf(id, context.selected)[1];
  if (root !== undefined && root === chainOf(other, context.selected)[1]) {
    return `${leaveOutFix(context, root)} in ${context.configFile}: it needs both ${id} and ${other}`;
  }
  const [first, second] = [leaveOutFix(context, id), leaveOutFix(context, other)];
  return `leave one of them out: ${first}, or ${second}, in ${context.configFile}`;
}

function checkConflicts(context: Context, kept: ReadonlyMap<string, KitModule>): void {
  const { selected } = context;
  for (const [id, kit] of kept) {
    for (const [index, other] of kit.manifest.conflicts.entries()) {
      if (!kept.has(other)) continue;
      fail({
        file: kit.file,
        location: `conflicts[${String(index)}]`,
        chain: chainOf(id, selected),
        problem: `conflicts with "${other}" (${chainOf(other, selected).join(' → ')}), and both are selected`,
        hint: conflictHint(context, id, other),
      });
    }
  }
}

/**
 * Resolves a preset plus `add` and `remove` into the modules to install, in install order, with what they require.
 * A missing dependency, a cycle or a conflict throws ResolveError. A `when` that does not hold only leaves a module out.
 */
export function resolveModules(request: ResolveRequest, catalog: Catalog, brand: Brand = BRAND): Resolution {
  const context: Context = {
    request,
    catalog,
    configFile: configPath(brand),
    selected: new Map(),
    removedRequirements: [],
  };
  const preset = findPreset(context);
  checkRequestedIds(context);
  seed(context, preset);
  addRequirements(context);
  const dropped = dropUnmatched(context);
  dropOrphans(context, dropped);
  const kept = new Map(
    kitsById(context.selected)
      .filter(({ manifest }) => !dropped.has(manifest.id))
      .map((kit) => [kit.manifest.id, kit]),
  );
  checkRemovedRequirements(context, kept);
  checkConflicts(context, kept);
  const reasons = [...dropped]
    .sort(([left], [right]) => compareText(left, right))
    .map(([id, reason]) => ({ id, reason }));
  return { preset, modules: installOrder(kept), dropped: reasons };
}
