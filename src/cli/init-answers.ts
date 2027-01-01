import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import { UsageError } from '../core/errors.js';
import type { Catalog } from '../core/loader.js';
import type { Lock } from '../core/lock.js';
import { type Stack, STACKS } from '../core/schema-parts.js';
import { quoted } from '../core/text.js';
import type { Asking } from './asking.js';
import { composeFlag } from './init-compose.js';
import { checkPermissionsFlag } from './init-permissions.js';
import type { InitFlags } from './init-run.js';
import { presetBudget } from './plan-lines.js';
import { moduleChanges } from './project-config.js';
import type { Choice } from './prompts.js';

const STACK_HINT = 'pass --stack ts, python, ts,python or none';

/** Reads `--stack ts|python|ts,python|none` (#27), or undefined when the flag is absent. */
export function stackFlag(value: string | undefined): Stack[] | undefined {
  if (value === undefined) return undefined;
  const names = value.split(',').map((name) => name.trim());
  if (names.length === 1 && names[0] === 'none') return [];
  const unknown = names.find((name) => !(STACKS as readonly string[]).includes(name));
  if (unknown !== undefined) {
    throw new UsageError({
      file: '--stack',
      location: '',
      problem: unknown === 'none' ? '"none" cannot go with a stack' : `${quoted(unknown)} is not a stack`,
      hint: STACK_HINT,
    });
  }
  return STACKS.filter((stack) => names.includes(stack));
}

/** Checks init's own flags before anything is read or asked, so a typo fails at once with the flag to fix (#27). */
export function checkInitFlags(
  flags: Pick<InitFlags, 'preset' | 'modules' | 'stack' | 'with' | 'permissions'>,
  catalog: Catalog,
): void {
  const names = catalog.presets.map((preset) => preset.name);
  if (flags.preset !== undefined && !names.includes(flags.preset)) {
    const problem = `${quoted(flags.preset)} is not a preset`;
    throw new UsageError({
      file: '--preset',
      location: '',
      problem,
      hint: `pass one of ${names.join(', ')}`,
    });
  }
  stackFlag(flags.stack);
  moduleChanges(flags.modules, undefined, catalog);
  composeFlag(flags.with);
  checkPermissionsFlag(flags.permissions, catalog);
}

/**
 * The files the lock owns in the kit's hook folder, such as its stop-check bundle, which init keeps, and which go on
 * running, while their module is left out (M7 removes them).
 */
export function ownedHooks(lock: Lock | undefined, brand: Brand): string[] {
  return [...(lock?.files.keys() ?? [])].filter((file) => file.startsWith(`${brand.hookDir}/`));
}

/** The warning for guard modules the config leaves out, saying that what init installed earlier stays in place. */
export function guardsOffWarning(guards: readonly string[], installed: boolean, brand: Brand): string {
  const leaves = `modules.remove in ${configPath(brand)} leaves out ${guards.join(', ')}`;
  if (!installed) {
    return `${leaves}, so the guards against dangerous commands and leaked secrets are off for everyone who runs init with this config`;
  }
  return (
    `${leaves}, but init removes nothing it installed earlier: the guards and deny rules already here stay on ` +
    'until you remove them, and are off wherever init sets up this config fresh'
  );
}

/**
 * The preset to install (#27): `--preset`, else the config's, as `update` would, else the user's pick from a list
 * that shows each preset's always-on token budget from budgets.json, else the catalog's default. Undefined when the
 * user cancels.
 */
export async function choosePreset(
  asking: Asking,
  catalog: Catalog,
  given: { readonly flag?: string | undefined; readonly configured?: string | undefined },
): Promise<string | undefined> {
  const known = given.flag ?? given.configured;
  if (known !== undefined || !asking.interactive) return known ?? catalog.defaultPreset;
  const choices: Choice<string>[] = catalog.presets.map((preset) => ({
    value: preset.name,
    label: preset.name,
    hint: `${preset.description.replace(/\.$/, '')} (${presetBudget(preset.name)})`,
  }));
  return asking.prompter.select('Choose a preset', choices, catalog.defaultPreset);
}
