import type { Brand } from '../core/brand.js';
import {
  configVersionFor,
  type OptionValue,
  type ProjectConfig,
  type SkillSource,
} from '../core/config-schema.js';
import { configPath, configSchemaUrl, type ParsedConfig, parseConfig } from '../core/config.js';
import { ConfigError, type ProblemReport, UsageError } from '../core/errors.js';
import { exactHash } from '../core/hash.js';
import { lenientRoot } from '../core/json.js';
import { repeatedKeyFinding } from '../core/json-entries.js';
import { withValue } from '../core/json-set.js';
import type { Catalog } from '../core/loader.js';
import type { Plan } from '../core/plan.js';
import type { Stack } from '../core/schema-parts.js';
import { quoted, splitBom } from '../core/text.js';
import { readConfined } from './project-files.js';

const SOURCE = 'the project config';

/** A project config already on disk: its exact text, and what that parses to in the current format. */
export interface ExistingConfig extends ParsedConfig {
  readonly text: string;
}

/**
 * What init settles for the config: the preset, the module changes, the stack when the user named one, module
 * option values init records, by module id, such as the tools format-on-edit runs, and the compose choice when the
 * user gave one in this run.
 */
export interface ConfigAnswers {
  readonly preset: string;
  readonly add: readonly string[];
  readonly remove: readonly string[];
  readonly stack?: readonly Stack[];
  readonly options?: Readonly<Record<string, Readonly<Record<string, OptionValue>>>>;
  readonly compose?: ProjectConfig['compose'];
  /** Where the skills come from, when `--skills` said so in this run. */
  readonly skills?: SkillSource | undefined;
  /** Whether to offer the plugin to everyone on the project, when a flag or the user said so in this run. */
  readonly offerPlugin?: boolean | undefined;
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
  return { text: state.content, ...parseConfig(state.content, brand) };
}

/**
 * Applies `--modules +id,-id` (#27) to the config's own `add` and `remove` lists: `+id` or a bare `id` adds a
 * module, `-id` leaves one out, and an id moves out of the other list. An unknown id names the flag and the ids.
 */
export function moduleChanges(
  value: string | undefined,
  config: ProjectConfig | undefined,
  catalog: Catalog,
): { add: string[]; remove: string[] } {
  let add = [...(config?.modules.add ?? [])];
  let remove = [...(config?.modules.remove ?? [])];
  for (const item of (value ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '')) {
    const id = item.replace(/^[+-]/, '');
    if (!catalog.modules.has(id)) {
      const known = [...catalog.modules.keys()].join(', ');
      throw new UsageError({
        file: '--modules',
        location: '',
        problem: `${quoted(id)} is not a module`,
        hint: `use +id or -id with one of ${known}`,
      });
    }
    const removing = item.startsWith('-');
    add = removing ? add.filter((name) => name !== id) : [...new Set([...add, id])];
    remove = removing ? [...new Set([...remove, id])] : remove.filter((name) => name !== id);
  }
  return { add, remove };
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
  const { preset, stack, skills, offerPlugin: offer } = answers;
  return [
    ...(config.preset === preset ? [] : [[['preset'], preset] as const]),
    ...modulesChanges(existing, answers),
    ...(stack === undefined || sameList(config.stack, stack) ? [] : [[['stack'], stack] as const]),
    ...optionChanges(existing, answers),
    ...(skills === undefined || config.skills === skills ? [] : [[['skills'], skills] as const]),
    ...(offer === undefined || config.offerPlugin === offer ? [] : [[['offerPlugin'], offer] as const]),
    ...composeChanges(existing, answers),
  ];
}

// Edits in place, so a number no double holds, the layout, the line ends and a byte-order mark stay as the user
// wrote them; of a key written twice the edit would change the one no reader uses, so that is refused.
function edited(text: string, changes: readonly Change[], file: string): string {
  const { bom, body } = splitBom(text);
  const repeated = repeatedKeyFinding(body, lenientRoot(body));
  if (repeated !== undefined) throw new ConfigError({ file, ...repeated });
  return bom + changes.reduce((current, [path, value]) => withValue(current, path, value), body);
}

function newConfig(answers: ConfigAnswers, version: string, brand: Brand): string {
  const { preset, add, remove, stack, options, skills, offerPlugin, compose } = answers;
  const fromPlugin = skills === 'plugin' ? { skills, offerPlugin } : {};
  const value = {
    $schema: configSchemaUrl(version, brand),
    version: configVersionFor(skills ?? 'local'),
    preset,
    ...(add.length + remove.length === 0 ? {} : { modules: { add, remove } }),
    ...{ stack, options, ...fromPlugin, compose },
  };
  return `${JSON.stringify(value, null, 2)}\n`;
}

/**
 * The config init writes (#27, ADR-0014): the existing file when the answers match it, changed only by a migration
 * that is due, or that file with the preset, modules, named stack, recorded options and compose choice edited where
 * they differ and every other byte as it was, in the format its skills ask for. A new config starts with `$schema`
 * (see `configSchemaUrl`) and `version`. `stack` is written only when the user named one, so detection decides
 * otherwise, and `compose` only when the user answered in this run.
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
 * The plan with the config written in the same transaction when it changed (ADR-0014): backed up and rolled back
 * with every other file, and refused with them when the config on disk is no longer the one init read, so an
 * edit made while init waited for a yes never meets files planned from the older config.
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
