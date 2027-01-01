import * as z from 'zod/mini';
import { CONFIG_STEPS } from './migrate/steps.js';
import { described, KEBAB_ID, kebabId, listOf, optionName, STACKS } from './schema-parts.js';

/** The newest config format this kit writes and reads (ADR-0014); a config without `version` is version 1. */
export const CONFIG_VERSION = CONFIG_STEPS.length + 1;
const SKILLS_VERSION = 2;

/** Where Claude Code gets the kit's skills: from files in the project, or from the kit's plugin (ADR-0016). */
export const SKILL_SOURCES = ['local', 'plugin'] as const;

/** One of {@link SKILL_SOURCES}. */
export type SkillSource = (typeof SKILL_SOURCES)[number];

/**
 * The format of a config by where its skills come from.
 * Version 2 only adds `skills`, so a project with its skills in files stays in version 1, which older kits read.
 * Those kits have to refuse a project that uses the plugin, or they would write the skills back.
 */
export function configVersionFor(source: SkillSource): number {
  // Version 2 is the newest, so the second test always holds today. Any later format is for every project.
  return source === 'local' && CONFIG_VERSION === SKILLS_VERSION ? 1 : CONFIG_VERSION;
}

/** The keys of `modules`, which adjust the preset. */
export const modulesShape = {
  add: listOf(kebabId, 'Modules to enable on top of the preset.'),
  remove: listOf(kebabId, 'Modules of the preset to leave out.'),
};

/** The keys of `compose`: the tools init offers to compose with (ADR-0008). */
export const composeShape = {
  superpowers: described(
    z._default(z.boolean(), false),
    'Whether to use obra/superpowers alongside the kit.',
  ),
  specKit: described(z._default(z.boolean(), false), 'Whether to use github/spec-kit alongside the kit.'),
};

const optionValue = z.union(
  [z.boolean(), z.number(), z.string(), z.array(z.string()), z.array(z.array(z.string()))],
  {
    error:
      "set it to true or false, a number, a string, a list of strings or a list of commands, as the module's option declares",
  },
);
// It names no version: set to the current one by hand, a file in an older format would skip its migration.
const VERSION_HINT = 'put back the version the file had, as git shows it; only the kit raises it';
const PRESET_HINT = 'set preset to the preset to install, such as small, medium or full';
const SKILLS_HINT = 'set skills to local or plugin';

/**
 * The contract of the project config (ADR-0014): what the user wants, which `update` renders from.
 * Its objects are not strict, so that an unknown key gives a warning and no error.
 */
export const configSchema = z
  .object({
    $schema: described(z.optional(z.string()), 'The JSON Schema for this file, for editors.'),
    version: described(
      z.optional(z.literal([...new Set(SKILL_SOURCES.map(configVersionFor))], { error: VERSION_HINT })),
      'The config format version, which the kit sets: 2 where the skills come from the plugin, else 1.',
    ),
    preset: described(
      z.string({ error: PRESET_HINT }).check(z.regex(KEBAB_ID, { error: PRESET_HINT })),
      'The preset.',
    ),
    modules: described(
      z._default(z.object(modulesShape), { add: [], remove: [] }),
      'Modules to add to or remove from the preset.',
    ),
    stack: described(
      z.optional(z.array(z.enum(STACKS))),
      'The project stack, overriding detection; an empty list means none.',
    ),
    options: described(
      z._default(z.record(kebabId, z.record(optionName, optionValue)), {}),
      'Module options by module id; each module declares its options and their defaults.',
    ),
    skills: described(
      z._default(z.enum(SKILL_SOURCES, { error: SKILLS_HINT }), 'local'),
      "Where the kit's skills come from: local, files in the project, or plugin, the kit's Claude Code plugin, which each person installs.",
    ),
    offerPlugin: described(
      z.optional(z.boolean({ error: 'set it to true or false' })),
      'Whether .claude/settings.json offers the plugin to everyone, where skills is plugin.',
    ),
    compose: described(
      z._default(z.object(composeShape), { superpowers: false, specKit: false }),
      'Tools setup offered to compose with (ADR-0008); nothing is installed because of this.',
    ),
  })
  .register(z.globalRegistry, {
    title: 'Project config',
    description: 'The project config: which preset and modules to install, and their options (ADR-0014).',
  });

/** A validated project config, with every default filled in. */
export type ProjectConfig = z.output<typeof configSchema>;

/** A module option value in the project config. */
export type OptionValue = z.output<typeof optionValue>;
