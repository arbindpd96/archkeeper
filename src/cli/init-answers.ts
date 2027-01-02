import type { Brand } from '../core/brand.js';
import { WORDS } from '../core/command-words.js';
import { configPath } from '../core/config.js';
import type { Catalog } from '../core/loader.js';
import { type Stack, STACKS } from '../core/schema-parts.js';
import { quoted } from '../core/text.js';
import { choiceFlag, listFlag } from './flags.js';
import { composeFlag } from './init-compose.js';
import { checkPermissionsFlag } from './init-permissions.js';
import type { InitFlags } from './init-run.js';
import { moduleChanges } from './project-config.js';

const STACK_HINT = 'pass --stack ts, python, ts,python or none';

/** Reads `--stack ts|python|ts,python|none`, or undefined when the flag is absent. */
export function stackFlag(value: string | undefined): Stack[] | undefined {
  if (value === undefined) return undefined;
  if (value.trim() === 'none') return [];
  return listFlag('--stack', value, STACKS, (unknown) => ({
    problem: unknown === 'none' ? '"none" cannot go with a stack' : `${quoted(unknown)} is not a stack`,
    hint: STACK_HINT,
  }));
}

/** Checks init's own flags before anything is read or asked, so a typo fails at once with the flag to fix. */
export function checkInitFlags(
  flags: Pick<InitFlags, 'preset' | 'modules' | 'stack' | 'with' | 'permissions'>,
  catalog: Catalog,
): void {
  const names = catalog.presets.map((preset) => preset.name);
  if (flags.preset !== undefined) {
    choiceFlag('--preset', flags.preset, names, (unknown) => ({
      problem: `${quoted(unknown)} is not a preset`,
      hint: `pass one of ${names.join(', ')}`,
    }));
  }
  stackFlag(flags.stack);
  moduleChanges(flags.modules, undefined, catalog);
  composeFlag(flags.with);
  checkPermissionsFlag(flags.permissions, catalog);
}

/** The warning for guard modules the config leaves out, saying that what init installed earlier stays in place. */
export function guardsOffWarning(guards: readonly string[], installed: boolean, brand: Brand): string {
  const leaves = `modules.remove in ${configPath(brand)} leaves out ${guards.join(', ')}`;
  if (!installed) {
    return `${leaves}, so the guards against dangerous commands and leaked secrets are off for everyone who runs ${WORDS.setup} with this config`;
  }
  return (
    `${leaves}, but ${WORDS.setup} removes nothing it installed earlier: the guards and deny rules already here stay on ` +
    `until you remove them, and are off wherever ${WORDS.setup} sets up this config fresh`
  );
}
