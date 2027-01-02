import type * as z from 'zod/mini';
import type { CodingAgent } from './agents.js';
import { type ComposeCatalog, composeCatalogSchema } from './compose-schema.js';
import { type Finding, ManifestError } from './errors.js';
import { checkSchema } from './issues.js';
import { parseJson } from './json.js';
import { manifestRuleFinding, retiredClash } from './manifest-rules.js';
import { retiredEntryClash } from './retired-rules.js';
import {
  type ModuleManifest,
  moduleManifestSchema,
  type PresetCatalog,
  presetCatalogSchema,
} from './manifest-schema.js';
import type { Stack } from './schema-parts.js';
import { compareText } from './text.js';

/** Reads a kit file by its package-relative path with forward slashes; returns undefined when it does not exist. */
export type ReadKitFile = (path: string) => string | undefined;

/** A validated module with the text of every template and hook script its manifest references. */
export interface KitModule {
  readonly manifest: ModuleManifest;
  /** Package-relative path of the manifest, for messages. */
  readonly file: string;
  /** Template and hook-script text by package-relative path. */
  readonly sources: ReadonlyMap<string, string>;
  /** Set on a standards pack: the projects a preset selects it for. */
  readonly pack?: PackAudience;
}

/** The projects a pack is for: those with one of its stacks that, if it names packages, depend on one of them. */
export interface PackAudience {
  readonly stack: readonly Stack[];
  readonly packages: readonly string[] | undefined;
}

/** A preset from `modules/presets.json`. */
export type Preset = PresetCatalog['presets'][number];

/** Everything the kit ships. */
export interface Catalog {
  /** The modules by id, in the order of their ids. */
  readonly modules: ReadonlyMap<string, KitModule>;
  /** The presets in chain order: each contains the one before it. */
  readonly presets: readonly Preset[];
  readonly defaultPreset: string;
  /** The tools init offers to compose with (ADR-0008), from `modules/compose.json`. */
  readonly compose: ComposeCatalog;
  /** The coding agents besides Claude Code that the kit knows, in the order of their ids. */
  readonly agents: readonly CodingAgent[];
}

const MODULE_SCHEMA = 'schema/module.schema.json';
const PRESETS_FILE = 'modules/presets.json';
const PRESETS_SCHEMA = 'presetCatalogSchema in src/core/manifest-schema.ts';
const COMPOSE_FILE = 'modules/compose.json';
const COMPOSE_SCHEMA = 'composeCatalogSchema in src/core/compose-schema.ts';

/** The package-relative path of a module's manifest. */
export function manifestPath(id: string): string {
  return `modules/${id}/module.json`;
}

/** The package-relative path of a template that a module's manifest names relative to its `files/` folder. */
export function templatePath(id: string, template: string): string {
  return `modules/${id}/files/${template}`;
}

/** Throws the ManifestError for a problem in a kit file. */
export function fail(file: string, finding: Finding): never {
  throw new ManifestError({ file, ...finding });
}

/** The parsed JSON of a kit file; one that is missing or malformed throws ManifestError. */
export function readJson(file: string, read: ReadKitFile): unknown {
  const text = read(file);
  if (text === undefined) fail(file, { location: '', problem: 'does not exist', hint: 'restore the file' });
  const parsed = parseJson(text);
  if (!parsed.ok) fail(file, parsed.finding);
  return parsed.value;
}

/** A kit file's `value` checked against `schema`, which messages call `schemaName`; a mismatch throws ManifestError. */
export function validate<Schema extends z.ZodMiniType>(
  schema: Schema,
  value: unknown,
  file: string,
  schemaName: string,
): z.output<Schema> {
  const result = checkSchema(schema, value, schemaName);
  if (!result.ok) fail(file, result.finding);
  return result.data;
}

function referencedSources(manifest: ModuleManifest): { field: string; path: string }[] {
  const fromFiles = manifest.files.flatMap((entry, index) =>
    entry.from === undefined
      ? []
      : [{ field: `files[${String(index)}].from`, path: templatePath(manifest.id, entry.from) }],
  );
  const fromBlocks = manifest.blocks.map((entry, index) => ({
    field: `blocks[${String(index)}].template`,
    path: templatePath(manifest.id, entry.template),
  }));
  const scripts = manifest.hooks.map((entry, index) => ({
    field: `hooks[${String(index)}].script`,
    path: entry.script,
  }));
  return [...fromFiles, ...fromBlocks, ...scripts];
}

function readSources(manifest: ModuleManifest, file: string, read: ReadKitFile): ReadonlyMap<string, string> {
  const sources = new Map<string, string>();
  for (const { field, path } of referencedSources(manifest)) {
    const text = read(path);
    if (text === undefined) {
      fail(file, {
        location: field,
        problem: `names ${path}, which does not exist`,
        hint: 'add the file or fix the path',
      });
    }
    sources.set(path, text);
  }
  return sources;
}

/** Loads a module and the files its manifest names; the first problem throws ManifestError. */
export function loadModule(id: string, read: ReadKitFile): KitModule {
  const file = manifestPath(id);
  const manifest = validate(moduleManifestSchema, readJson(file, read), file, MODULE_SCHEMA);
  if (manifest.id !== id) {
    fail(file, {
      location: 'id',
      problem: `"${manifest.id}" differs from its folder "${id}"`,
      hint: `set id to "${id}"`,
    });
  }
  const broken = manifestRuleFinding(manifest);
  if (broken !== undefined) fail(file, broken);
  return { manifest, file, sources: readSources(manifest, file, read) };
}

function loadPresets(read: ReadKitFile): PresetCatalog {
  const catalog = validate(presetCatalogSchema, readJson(PRESETS_FILE, read), PRESETS_FILE, PRESETS_SCHEMA);
  const names = catalog.presets.map((preset) => preset.name);
  const repeated = names.findIndex((name, index) => names.indexOf(name) !== index);
  if (repeated !== -1) {
    fail(PRESETS_FILE, {
      location: `presets[${String(repeated)}].name`,
      problem: 'repeats a preset',
      hint: 'name each preset once',
    });
  }
  if (!names.includes(catalog.default)) {
    fail(PRESETS_FILE, {
      location: 'default',
      problem: `"${catalog.default}" is not a preset`,
      hint: `use one of ${names.join(', ')}`,
    });
  }
  return catalog;
}

// Each preset contains the one before it, so a module in one preset must be in every later one.
function presetFinding(manifest: ModuleManifest, chain: readonly string[]): Finding | undefined {
  const unknown = manifest.presets.findIndex((name) => !chain.includes(name));
  if (unknown !== -1) {
    return {
      location: `presets[${String(unknown)}]`,
      problem: 'is not a preset',
      hint: `use ${chain.join(', ')}`,
    };
  }
  const first = chain.find((name) => manifest.presets.includes(name));
  if (first === undefined) return undefined;
  const missing = chain.slice(chain.indexOf(first)).find((name) => !manifest.presets.includes(name));
  if (missing === undefined) return undefined;
  return {
    location: 'presets',
    problem: `lists "${first}" but not "${missing}"`,
    hint: `add "${missing}": each preset contains the one before it (${chain.join(' ⊂ ')})`,
  };
}

// An unknown id in requires fails resolution with its chain; one in conflicts would silently turn the conflict off.
function checkConflicts(modules: ReadonlyMap<string, KitModule>): void {
  for (const kit of modules.values()) {
    for (const [index, id] of kit.manifest.conflicts.entries()) {
      if (modules.has(id)) continue;
      fail(kit.file, {
        location: `conflicts[${String(index)}]`,
        problem: `"${id}" is not a module`,
        hint: `use one of ${[...modules.keys()].join(', ')}`,
      });
    }
  }
}

/** Loads the modules, presets and compose offers and checks them against each other; `packs` join as modules. */
export function loadCatalog(
  moduleIds: readonly string[],
  read: ReadKitFile,
  packs: readonly KitModule[] = [],
  agents: readonly CodingAgent[] = [],
): Catalog {
  const presets = loadPresets(read);
  const chain = presets.presets.map((preset) => preset.name);
  const modules = new Map<string, KitModule>();
  const kits = [...moduleIds.map((id) => loadModule(id, read)), ...packs];
  for (const kit of kits.sort((left, right) => compareText(left.manifest.id, right.manifest.id))) {
    const { id } = kit.manifest;
    const broken = presetFinding(kit.manifest, chain);
    if (broken !== undefined) fail(kit.file, broken);
    const other = modules.get(id);
    if (other !== undefined) {
      const problem = `gives the id "${id}", which ${other.file} has`;
      fail(kit.file, { location: '', problem, hint: 'rename one of the two folders' });
    }
    modules.set(id, kit);
  }
  checkConflicts(modules);
  const manifests = [...modules.values()].map((kit) => kit.manifest);
  const clash = retiredClash(manifests) ?? retiredEntryClash(manifests);
  if (clash !== undefined) fail(manifestPath(clash.id), clash.finding);
  const compose = validate(composeCatalogSchema, readJson(COMPOSE_FILE, read), COMPOSE_FILE, COMPOSE_SCHEMA);
  return { modules, presets: presets.presets, defaultPreset: presets.default, compose, agents };
}
