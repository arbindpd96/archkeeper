import type { Brand } from '../core/brand.js';
import { UPGRADE } from '../core/command-words.js';
import { configPath, configSchemaUrl, kitSchemaVersion, parseConfig } from '../core/config.js';
import { ConfigError } from '../core/errors.js';
import { isRecord, lenientRoot, parseJson } from '../core/json.js';
import type { StackProfile } from '../core/stack-profile.js';
import { splitBom } from '../core/text.js';
import { compareVersions } from '../core/version.js';
import { recordedTools, type Settled, settle } from './init-tools.js';
import { type ExistingConfig, moduleChanges, type NextConfig } from './project-config.js';
import { isSelected } from './run.js';
import { STOP_CHECK } from './stop-option.js';
import type { ModuleChoice, UpdateRun } from './update-run.js';

function refuseNewer(written: string, version: string, brand: Brand): never {
  throw new ConfigError({
    file: configPath(brand),
    location: '$schema',
    problem: `was written by ${brand.displayName} ${written}, as its $schema says, newer than this one (${version})`,
    ...UPGRADE,
  });
}

/** The `$schema` a kit no newer than this one wrote in the config text, or undefined; one of a newer kit throws. */
export function kitSchema(text: string, version: string, brand: Brand): string | undefined {
  const parsed = parseJson(text);
  const url = parsed.ok && isRecord(parsed.value) ? parsed.value.$schema : undefined;
  if (typeof url !== 'string') return undefined;
  const written = kitSchemaVersion(url, brand);
  if (written === undefined) return undefined;
  if (compareVersions(written, version) > 0) refuseNewer(written, version, brand);
  return url;
}

// JSON readers take the last of two equal keys, where jsonc-parser's own edit would change the first.
function withSchema(text: string, url: string): string {
  const { bom, body } = splitBom(text);
  const property = lenientRoot(body)?.children?.findLast((node) => node.children?.[0]?.value === '$schema');
  const old = property?.children?.[1];
  if (old === undefined) return text;
  return bom + body.slice(0, old.offset) + JSON.stringify(url) + body.slice(old.offset + old.length);
}

/**
 * The config with `$schema` moved to the running kit's version; a value the user set stays as it is.
 * A `$schema` of a newer kit throws, since an older kit would move it back.
 */
export function movedSchema(next: NextConfig, version: string, brand: Brand): NextConfig {
  const url = kitSchema(next.text, version, brand);
  const wanted = configSchemaUrl(version, brand);
  if (url === undefined || url === wanted) return next;
  const text = withSchema(next.text, wanted);
  return { ...parseConfig(text, brand), text, changed: true };
}

/** The words `setup --parts` takes for the same choice, such as `+knowledge`. */
export function moduleWords({ ids, isOn }: ModuleChoice): string {
  return ids.map((id) => `${isOn ? '+' : '-'}${id}`).join(',');
}

// The stop check can be on and still wait for its command, so turning it on always counts.
function isOnAlready(run: UpdateRun, profile: StackProfile, existing: ExistingConfig): boolean {
  const { choice } = run;
  if (choice?.isOn !== true || choice.ids.includes(STOP_CHECK)) return false;
  const { preset, modules } = existing.config;
  if (choice.ids.some((id) => modules.remove.includes(id))) return false;
  const settled = settle(run, profile, existing, { preset, ...modules });
  return choice.ids.every((id) => isSelected(settled, id));
}

/**
 * Settles what update renders, without asking, from the config or what the `modules` command chose.
 * A part that is on already changes nothing in the config.
 */
export function updateSettled(run: UpdateRun, profile: StackProfile, existing: ExistingConfig): Settled {
  const { config } = existing;
  const { choice } = run;
  const options = choice?.options;
  const isNew = choice !== undefined && !isOnAlready(run, profile, existing);
  const words = isNew ? moduleWords(choice) : undefined;
  const lists = moduleChanges(words, config, run.session.catalog);
  const answers = { preset: config.preset, ...lists, ...(options === undefined ? {} : { options }) };
  const plain = settle(run, profile, existing, answers);
  const tools = recordedTools(plain, profile);
  const settled =
    tools === undefined
      ? plain
      : settle(run, profile, existing, { ...answers, options: { ...options, ...tools } });
  return { ...settled, next: movedSchema(settled.next, run.kit.version, run.brand) };
}
