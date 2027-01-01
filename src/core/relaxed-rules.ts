import type { Brand } from './brand.js';
import { CHECK_RULES, checkRule, checksFinding, PERMISSIONS } from './check-commands.js';
import { configPath } from './config.js';
import { ConfigError } from './errors.js';
import type { KitModule } from './loader.js';
import { type ModuleManifest, SETTINGS_FILE } from './manifest-schema.js';
import { moduleOptions, type ResolvedOptions } from './options.js';
import { withoutOptedOut } from './opt-out.js';
import type { Ownable } from './plan-types.js';
import { permissionKey } from './render-json.js';
import { isPackageFolder } from './package-folder.js';
import { isStringList, quoted } from './text.js';

/** The preset that lets the confirmed check commands run without a prompt. */
export const RELAXED = 'relaxed';
/** The module whose guard-bash keeps asking about a confirmed command outside its folders. */
export const GUARDS = 'safety';
/** The option of that module which records the confirmed commands. */
export const CHECKS_OPTION = 'checkCommands';
const FOLDERS_OPTION = 'checkFolders';
const PATTERN = /[*?[]/;

const GUARD_SCRIPT = 'dist/hooks/guard-bash.mjs';
const KEYS: ReadonlySet<string> = new Set(CHECK_RULES.map((rule) => permissionKey('allow', rule)));

/** Whether the selected modules register guard-bash, without which no allow rule is written (ADR-0023, limits 7 and 8). */
export function hasBashGuard(
  manifests: readonly ModuleManifest[],
  options: ResolvedOptions | undefined,
): boolean {
  return manifests.some(
    (manifest) =>
      manifest.id === GUARDS &&
      withoutOptedOut(manifest, moduleOptions(options, manifest)).hooks.some(
        (hook) => hook.script === GUARD_SCRIPT,
      ),
  );
}

/** The folders besides the project's root that the config lets the confirmed commands run in. */
export function checkFolders(safety: Readonly<Record<string, unknown>> | undefined): readonly string[] {
  const folders = safety?.[FOLDERS_OPTION];
  return isStringList(folders) ? folders : [];
}

function refuseFolders(options: ResolvedOptions | undefined, brand: Brand): void {
  const folders = checkFolders(options?.get(GUARDS));
  const index = folders.findIndex((folder) => !isPackageFolder(folder) || PATTERN.test(folder));
  const folder = folders[index];
  if (folder === undefined) return;
  const why = PATTERN.test(folder)
    ? 'a pattern, and only the path of one folder counts'
    : 'where no command may run without a prompt';
  throw new ConfigError({
    file: configPath(brand),
    location: `options.${GUARDS}.${FOLDERS_OPTION}[${String(index)}]`,
    problem: `is ${quoted(folder)}, ${why}`,
    hint: 'remove it, or name a folder inside the project and outside node_modules by its path from the root',
  });
}

// The record in the config is the one source of the rules, so a command in it that no rule may allow stops the run.
function confirmedChecks(
  manifests: readonly ModuleManifest[],
  options: ResolvedOptions | undefined,
  brand: Brand,
): readonly string[] {
  const module = manifests.find((manifest) => manifest.id === PERMISSIONS);
  if (module === undefined || moduleOptions(options, module).preset !== RELAXED) return [];
  const recorded = options?.get(GUARDS)?.[CHECKS_OPTION];
  if (!hasBashGuard(manifests, options) || !isStringList(recorded)) return [];
  refuseFolders(options, brand);
  const problem = checksFinding(recorded);
  if (problem === undefined) return recorded;
  const location = `options.${GUARDS}.${CHECKS_OPTION}${problem.location}`;
  throw new ConfigError({ ...problem, file: configPath(brand), location });
}

/**
 * The modules, with the relaxed preset's allow rules in the permissions module (ADR-0023).
 * There is one exact rule for each check command the config records.
 * Unless the config chooses relaxed and guard-bash is on, the modules stay as they are.
 */
export function withCheckRules(
  kits: readonly KitModule[],
  options: ResolvedOptions | undefined,
  brand: Brand,
): readonly KitModule[] {
  const manifests = kits.map((kit) => kit.manifest);
  const checks = confirmedChecks(manifests, options, brand);
  if (checks.length === 0) return kits;
  return kits.map((kit) => {
    if (kit.manifest.id !== PERMISSIONS) return kit;
    const files = kit.manifest.files.map((file) => ({ ...file, when: undefined }));
    return { ...kit, manifest: { ...kit.manifest, files, permissions: { allow: checks.map(checkRule) } } };
  });
}

/** The relaxed preset's allow rules as settings entries, which init takes out as soon as the config lacks them. */
export const checkRulesOwnable: Ownable = (path, entry) =>
  path === SETTINGS_FILE && entry !== undefined && KEYS.has(entry);
