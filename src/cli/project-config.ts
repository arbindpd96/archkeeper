import type { Brand } from '../core/brand.js';
import { type OptionValue, type ProjectConfig, WRITTEN_CONFIG_VERSION } from '../core/config-schema.js';
import { configPath, configSchemaUrl, type ParsedConfig, parseConfig } from '../core/config.js';
import { ConfigError, type ProblemReport, UsageError } from '../core/errors.js';
import { exactHash } from '../core/hash.js';
import { lenientRoot } from '../core/json.js';
import { repeatedKeyFinding } from '../core/json-entries.js';
import { withValue } from '../core/json-set.js';
import type { Catalog } from '../core/loader.js';
import { gitConflict } from '../core/merge3/marked-conflict.js';
import { helperWords, isHelper, partIds } from '../core/parts.js';
import type { Plan } from '../core/plan.js';
import { RETIRED_MODULES } from '../core/retired-modules.js';
import type { Stack } from '../core/schema-parts.js';
import { quoted, splitBom } from '../core/text.js';
import { readConfined } from './project-files.js';

const SOURCE = 'the project config';

/** A project config already on disk: its exact text, and what that parses to in the current format. */
export interface ExistingConfig extends ParsedConfig {
  readonly text: string;
}

/** What init settles for the config; a field is absent when this run has no answer for it. */
export interface ConfigAnswers {
  readonly preset: string;
  readonly add: readonly string[];
  readonly remove: readonly string[];
  readonly stack?: readonly Stack[];
  readonly options?: Readonly<Record<string, Readonly<Record<string, OptionValue>>>>;
  readonly compose?: ProjectConfig['compose'];
}

/** The config init leaves: its text, whether that differs from the file on disk, its parsed value and warnings. */
export interface NextConfig {
  readonly text: string;
  readonly changed: boolean;
  readonly config: ProjectConfig;
  readonly warnings: readonly ProblemReport[];
}

/** Reads and validates `<state dir>/config.json` (ADR-0014), or returns undefined when there is none. */
export function readExistingConfig(rootReal: string, brand: Brand): ExistingConfig | undefined {
  const file = configPath(brand);
  const state = readConfined(rootReal, file, SOURCE);
  if (state === undefined) return undefined;
  if (state.kind !== 'file') {
    throw new ConfigError({
      file,
      location: '',
      problem: 'is not a regular text file, so the kit does not read it',
      hint: 'replace it with a regular file, or delete it to start from the defaults',
    });
  }
  const conflict = gitConflict(state.content);
  if (conflict !== undefined) {
    throw new ConfigError({
      file,
      location: `line ${String(conflict.first)}`,
      problem: 'starts a conflict that git left',
      hint: 'keep what you want of both sides, delete the marker lines and run again; the kit wrote nothing',
    });
  }
  return { text: state.content, ...parseConfig(state.content, brand) };
}

function refuseUnknown(id: string, catalog: Catalog): void {
  const known = partIds(catalog);
  if (known.includes(id)) return;
  const words = isHelper(id, catalog)
    ? helperWords(id, catalog)
    : { problem: `${quoted(id)} is not a module`, hint: `use +id or -id with one of ${known.join(', ')}` };
  throw new UsageError({ file: '--parts', location: '', ...words });
}

interface ModuleLists {
  add: string[];
  remove: string[];
}

function withItem({ add, remove }: ModuleLists, item: string, catalog: Catalog): ModuleLists {
  const id = item.replace(/^[+-]/, '');
  const removing = item.startsWith('-');
  const without = (ids: readonly string[]): string[] => ids.filter((name) => name !== id);
  const isNamedHelper = isHelper(id, catalog) && [...add, ...remove].includes(id);
  if (removing && (RETIRED_MODULES.has(id) || isNamedHelper)) {
    return { add: without(add), remove: without(remove) };
  }
  refuseUnknown(id, catalog);
  if (removing) return { add: without(add), remove: [...new Set([...remove, id])] };
  const needed = catalog.modules.get(id)?.manifest.requires ?? [];
  const isInTheWay = (name: string): boolean => needed.includes(name) && isHelper(name, catalog);
  return { add: [...new Set([...add, id])], remove: without(remove).filter((name) => !isInTheWay(name)) };
}

/**
 * Applies `--parts +id,-id` to the config's own `add` and `remove` lists; an unknown id is refused.
 * A bare `id` adds a module, and an id moves out of the other list. A module that is gone only leaves both lists, and
 * so does one that only comes with others.
 */
export function moduleChanges(
  value: string | undefined,
  config: ProjectConfig | undefined,
  catalog: Catalog,
): ModuleLists {
  const items = (value ?? '').split(',').map((part) => part.trim());
  const { add = [], remove = [] } = config?.modules ?? {};
  return items
    .filter((item) => item !== '')
    .reduce((lists, item) => withItem(lists, item, catalog), { add: [...add], remove: [...remove] });
}

function sameList(left: readonly string[] | undefined, right: readonly string[] | undefined): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

type Change = readonly [path: readonly string[], value: unknown];

function modulesChanges({ raw, config }: ExistingConfig, { add, remove }: ConfigAnswers): Change[] {
  const { modules } = config;
  const changes: Change[] = [
    ...(sameList(modules.add, add) ? [] : [[['modules', 'add'], add] as const]),
    ...(sameList(modules.remove, remove) ? [] : [[['modules', 'remove'], remove] as const]),
  ];
  return raw.modules === undefined && changes.length > 0 ? [[['modules'], { add, remove }]] : changes;
}

function optionChanges({ config }: ExistingConfig, { options = {} }: ConfigAnswers): Change[] {
  return Object.entries(options).flatMap(([id, values]) =>
    Object.entries(values)
      .filter(([name, value]) => JSON.stringify(config.options[id]?.[name]) !== JSON.stringify(value))
      .map(([name, value]): Change => [['options', id, name], value]),
  );
}

// A config without compose reads as no to both, so a no is on disk only where the config has the key.
function composeChanges({ raw, config }: ExistingConfig, { compose }: ConfigAnswers): Change[] {
  if (compose === undefined) return [];
  if (raw.compose === undefined) return [[['compose'], compose]];
  return (['superpowers', 'specKit'] as const)
    .filter((tool) => config.compose[tool] !== compose[tool])
    .map((tool): Change => [['compose', tool], compose[tool]]);
}

// Each value the answers change in the config on disk; none when they match it.
function changesTo(existing: ExistingConfig, answers: ConfigAnswers): Change[] {
  const { config } = existing;
  const { preset, stack } = answers;
  return [
    ...(config.preset === preset ? [] : [[['preset'], preset] as const]),
    ...modulesChanges(existing, answers),
    ...(stack === undefined || sameList(config.stack, stack) ? [] : [[['stack'], stack] as const]),
    ...optionChanges(existing, answers),
    ...composeChanges(existing, answers),
  ];
}

// Edits in place, so large numbers, the layout, the line ends and a byte-order mark stay as the user wrote them.
// Of a key written twice the edit would change the one no reader uses, so that is refused.
function edited(text: string, changes: readonly Change[], file: string): string {
  const { bom, body } = splitBom(text);
  const repeated = repeatedKeyFinding(body, lenientRoot(body));
  if (repeated !== undefined) throw new ConfigError({ file, ...repeated });
  return bom + changes.reduce((current, [path, value]) => withValue(current, path, value), body);
}

function newConfig(answers: ConfigAnswers, version: string, brand: Brand): string {
  const { preset, add, remove, stack, options, compose } = answers;
  const value = {
    $schema: configSchemaUrl(version, brand),
    version: WRITTEN_CONFIG_VERSION,
    preset,
    ...(add.length + remove.length === 0 ? {} : { modules: { add, remove } }),
    ...{ stack, options, compose },
  };
  return `${JSON.stringify(value, null, 2)}\n`;
}

/**
 * The config init writes: the existing file, edited only where the answers differ or a migration is due (ADR-0014).
 * `stack` is written only when the user named one, so that detection decides otherwise.
 */
export function nextConfig(
  existing: ExistingConfig | undefined,
  answers: ConfigAnswers,
  version: string,
  brand: Brand,
): NextConfig {
  if (existing === undefined) {
    const text = newConfig(answers, version, brand);
    return { text, changed: true, ...parseConfig(text, brand) };
  }
  const { current, config, warnings } = existing;
  const changes = changesTo(existing, answers);
  if (changes.length === 0) return { text: current, changed: current !== existing.text, config, warnings };
  const parsed = parseConfig(edited(current, changes, configPath(brand)), brand);
  return { text: parsed.current, changed: true, config: parsed.config, warnings: parsed.warnings };
}

/**
 * The plan with the changed config in the same transaction, backed up and rolled back with the rest (ADR-0014).
 * An edit made while init waits for a yes is refused, so it never meets files planned from the older config.
 */
export function withConfig(
  plan: Plan,
  next: NextConfig,
  existing: ExistingConfig | undefined,
  brand: Brand,
): Plan {
  if (!next.changed) return plan;
  const file = configPath(brand);
  return {
    ...plan,
    writes: new Map(plan.writes).set(file, next.text),
    expected: new Map(plan.expected).set(file, existing === undefined ? null : exactHash(existing.text)),
  };
}
