import * as z from 'zod/mini';
import { CONFIG_STEPS } from './migrate/steps.js';
import { described, KEBAB_ID, kebabId, listOf, optionName, STACKS } from './schema-parts.js';

/** The newest config format this kit reads (ADR-0014); a config without `version` is version 1. */
export const CONFIG_VERSION = CONFIG_STEPS.length + 1;
const SKILLS_VERSION = 2;

/**
 * The config format this kit writes: 1 while 2 is the newest, and the newest after that.
 * Version 2 only added `skills`, which is gone (ADR-0024), and older kits read version 1.
 */
export const WRITTEN_CONFIG_VERSION: number = CONFIG_VERSION === SKILLS_VERSION ? 1 : CONFIG_VERSION;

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

/**
 * The contract of the project config (ADR-0014): what the user wants, which `update` renders from.
 * Its objects are not strict, so that an unknown key gives a warning and no error.
 */
export const configSchema = z
  .object({
    $schema: described(z.optional(z.string()), 'The JSON Schema for this file, for editors.'),
    version: described(
      z.optional(z.literal(WRITTEN_CONFIG_VERSION, { error: VERSION_HINT })),
      'The config format version, which the kit sets.',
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
