import { BRAND, type Brand } from './brand.js';
import { configPath } from './config.js';
import type { DirectDependencies } from './direct-dependencies.js';
import { ResolveError } from './errors.js';
import { installOrder } from './install-order.js';
import type { Catalog, KitModule, Preset } from './loader.js';
import type { ModuleManifest } from './manifest-schema.js';
import { moduleOptions, type ResolvedOptions } from './options.js';
import type { Stack } from './schema-parts.js';
import { compareText } from './text.js';
import { whenMismatch } from './when.js';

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

interface Context {
  readonly request: ResolveRequest;
  readonly catalog: Catalog;
  readonly configFile: string;
  readonly origins: Map<string, Origin>;
  /** Requirements that `modules.remove` drops; an error only if the module that needs one is kept. */
  readonly removedRequirements: Failure[];
}

interface Failure {
  readonly file: string;
  readonly location: string;
  readonly chain: readonly string[];
  readonly problem: string;
  readonly hint: string;
}

function fail({ file, location, chain, problem, hint }: Failure): never {
  const shown = chain.length === 0 ? problem : `${problem}: ${chain.join(' → ')}`;
  throw new ResolveError({ file, location, problem: shown, hint, chain });
}

function chainOf(id: string, origins: ReadonlyMap<string, Origin>): string[] {
  const chain = [id];
  let origin = origins.get(id);
  while (origin !== undefined && 'requiredBy' in origin) {
    chain.unshift(origin.requiredBy);
    origin = origins.get(origin.requiredBy);
  }
  if (origin !== undefined) chain.unshift(origin.label);
  return chain;
}

function knownIds(catalog: Catalog): string {
  return [...catalog.modules.keys()].join(', ');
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
  for (const [list, ids] of [
    ['add', request.add ?? []],
    ['remove', request.remove ?? []],
  ] as const) {
    const index = ids.findIndex((id) => !catalog.modules.has(id));
    if (index === -1) continue;
    const problem = `${JSON.stringify(ids[index] ?? '')} is not a module`;
    fail({
      file: configFile,
      location: `modules.${list}[${String(index)}]`,
      chain: [],
      problem,
      hint: `use one of ${knownIds(catalog)}`,
    });
  }
  const both = (request.remove ?? []).findIndex((id) => (request.add ?? []).includes(id));
  if (both === -1) return;
  const problem = `${JSON.stringify(request.remove?.[both] ?? '')} is also in modules.add`;
  fail({
    file: configFile,
    location: `modules.remove[${String(both)}]`,
    chain: [],
    problem,
    hint: 'list it in add or in remove, not both',
  });
}

// A pack for a language or framework the project lacks is not selected, so init does not list every such pack as left
// out. One that modules.add names needs only its language: the user knows of a framework detection cannot see.
function isOtherProjectsPack({ pack }: KitModule, { stack, dependencies }: ResolveRequest): boolean {
  if (pack === undefined) return false;
  const shared = pack.stack.filter((name) => stack.includes(name));
  if (pack.packages === undefined) return shared.length === 0;
  return !pack.packages.some((name) => shared.some((language) => dependencies?.[language].has(name)));
}

function seed(context: Context, preset: Preset): void {
  const removed = new Set(context.request.remove ?? []);
  for (const [id, kit] of context.catalog.modules) {
    if (isOtherProjectsPack(kit, context.request)) continue;
    if (kit.manifest.presets.includes(preset.name) && !removed.has(id)) {
      context.origins.set(id, { label: `preset ${preset.name}` });
    }
  }
  for (const id of context.request.add ?? []) {
    if (!context.origins.has(id)) context.origins.set(id, { label: 'modules.add' });
  }
}

function requireModule(context: Context, kit: KitModule, index: number): string | undefined {
  const { catalog, configFile, origins, request } = context;
  const id = kit.manifest.requires[index] ?? '';
  const chain = [...chainOf(kit.manifest.id, origins), id];
  if (!catalog.modules.has(id)) {
    const hint = `fix the id in ${kit.file}, or add modules/${id}/module.json`;
    fail({
      file: kit.file,
      location: `requires[${String(index)}]`,
      chain,
      problem: `requires "${id}", which is not a module`,
      hint,
    });
  }
  const removed = (request.remove ?? []).indexOf(id);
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
  if (origins.has(id)) return undefined;
  origins.set(id, { requiredBy: kit.manifest.id });
  return id;
}

function addRequirements(context: Context): void {
  const queue = [...context.origins.keys()].sort(compareText);
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    const kit = context.catalog.modules.get(next);
    for (let index = 0; kit !== undefined && index < kit.manifest.requires.length; index += 1) {
      const added = requireModule(context, kit, index);
      if (added !== undefined) queue.push(added);
    }
  }
}

function isPluginOnly({ files }: ModuleManifest): boolean {
  return files.length > 0 && files.every((file) => file.target === 'plugin');
}

function unmatched({ request, catalog, origins }: Context): Map<string, string> {
  const dropped = new Map<string, string>();
  for (const id of [...origins.keys()].sort(compareText)) {
    const manifest = catalog.modules.get(id)?.manifest;
    if (manifest === undefined) continue;
    const options = moduleOptions(request.options, manifest);
    const reason = isPluginOnly(manifest)
      ? 'comes with the Claude Code plugin, not with init'
      : whenMismatch(manifest.when, request.stack, options, request.tools ?? []);
    if (reason !== undefined) dropped.set(id, reason);
  }
  return dropped;
}

// A module that requires a left-out module is left out too, until nothing changes.
function dropUnmatched(context: Context): Map<string, string> {
  const dropped = unmatched(context);
  const requires = (id: string): readonly string[] =>
    context.catalog.modules.get(id)?.manifest.requires ?? [];
  for (let changed = true; changed;) {
    changed = false;
    for (const id of [...context.origins.keys()]
      .sort(compareText)
      .filter((candidate) => !dropped.has(candidate))) {
      const missing = requires(id).find((required) => dropped.has(required));
      if (missing === undefined) continue;
      dropped.set(id, `requires ${missing}, which was left out`);
      changed = true;
    }
  }
  return dropped;
}

// A module added only because a left-out module required it is not needed any more.
function dropOrphans({ catalog, origins }: Context, dropped: Map<string, string>): void {
  const needed = new Set<string>();
  const visit = (id: string): void => {
    if (needed.has(id) || dropped.has(id)) return;
    needed.add(id);
    for (const required of catalog.modules.get(id)?.manifest.requires ?? []) visit(required);
  };
  for (const [id, origin] of origins) {
    if ('label' in origin) visit(id);
  }
  for (const [id, origin] of origins) {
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
function leaveOutFix({ origins, request }: Context, id: string): string {
  const [label, root = id] = chainOf(id, origins);
  const named = root === id ? root : `${root}, which needs ${id},`;
  if (label === 'modules.add') return `drop ${named} from modules.add`;
  if ((request.add ?? []).includes(root)) {
    return `drop ${named} from modules.add and list it in modules.remove`;
  }
  return `list ${named} in modules.remove`;
}

function conflictHint(context: Context, id: string, other: string): string {
  const root = chainOf(id, context.origins)[1];
  if (root !== undefined && root === chainOf(other, context.origins)[1]) {
    return `${leaveOutFix(context, root)} in ${context.configFile}: it needs both ${id} and ${other}`;
  }
  const [first, second] = [leaveOutFix(context, id), leaveOutFix(context, other)];
  return `leave one of them out: ${first}, or ${second}, in ${context.configFile}`;
}

function checkConflicts(context: Context, kept: ReadonlyMap<string, KitModule>): void {
  const { origins } = context;
  for (const [id, kit] of kept) {
    const index = kit.manifest.conflicts.findIndex((other) => kept.has(other));
    if (index === -1) continue;
    const other = kit.manifest.conflicts[index] ?? '';
    const problem = `conflicts with "${other}" (${chainOf(other, origins).join(' → ')}), and both are selected`;
    const hint = conflictHint(context, id, other);
    fail({
      file: kit.file,
      location: `conflicts[${String(index)}]`,
      chain: chainOf(id, origins),
      problem,
      hint,
    });
  }
}

/**
 * Resolves a preset plus `add` and `remove` into the modules to install (#19): requirements are added,
 * modules whose `when` does not hold are left out with a reason, and the result is in install order with ties
 * broken by id. A missing dependency, a cycle or a conflict throws ResolveError that shows the chain and a fix.
 */
export function resolveModules(request: ResolveRequest, catalog: Catalog, brand: Brand = BRAND): Resolution {
  const context: Context = {
    request,
    catalog,
    configFile: configPath(brand),
    origins: new Map(),
    removedRequirements: [],
  };
  const preset = findPreset(context);
  checkRequestedIds(context);
  seed(context, preset);
  addRequirements(context);
  const dropped = dropUnmatched(context);
  dropOrphans(context, dropped);
  const kept = new Map(
    [...context.origins.keys()]
      .filter((id) => !dropped.has(id))
      .sort(compareText)
      .flatMap((id) => {
        const kit = catalog.modules.get(id);
        return kit === undefined ? [] : [[id, kit] as const];
      }),
  );
  checkRemovedRequirements(context, kept);
  checkConflicts(context, kept);
  const reasons = [...dropped]
    .sort(([left], [right]) => compareText(left, right))
    .map(([id, reason]) => ({ id, reason }));
  return { preset, modules: installOrder(kept), dropped: reasons };
}
