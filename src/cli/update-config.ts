import type { Brand } from '../core/brand.js';
import { configPath, configSchemaUrl, kitSchemaVersion, parseConfig } from '../core/config.js';
import { ConfigError } from '../core/errors.js';
import { isRecord, lenientRoot, parseJson } from '../core/json.js';
import type { StackProfile } from '../core/stack-profile.js';
import { BYTE_ORDER_MARK } from '../core/text.js';
import { compareVersions } from '../core/version.js';
import { moduleChanges } from './init-answers.js';
import type { ExistingConfig, NextConfig } from './init-config.js';
import { recordedTools, type Settled, settle } from './init-tools.js';
import type { ModuleChoice, UpdateRun } from './update-run.js';

function refuseNewer(written: string, version: string, brand: Brand): never {
  throw new ConfigError({
    file: configPath(brand),
    location: '$schema',
    problem: `was written by ${brand.displayName} ${written}, as its $schema says, newer than this one (${version})`,
    hint: `upgrade ${brand.displayName} (npx ${brand.npmName}@latest) and run it again`,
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
  const bom = text.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK : '';
  const body = text.slice(bom.length);
  const property = lenientRoot(body)?.children?.findLast((node) => node.children?.[0]?.value === '$schema');
  const old = property?.children?.[1];
  if (old === undefined) return text;
  return bom + body.slice(0, old.offset) + JSON.stringify(url) + body.slice(old.offset + old.length);
}

/**
 * The config with `$schema` pinned to the running kit's version where the kit wrote it (M3's decision), edited in
 * place so every other byte stays; a value the user set stays as it is. A `$schema` of a newer kit throws, since an
 * older kit would move it back.
 */
export function movedSchema(next: NextConfig, version: string, brand: Brand): NextConfig {
  const url = kitSchema(next.text, version, brand);
  const wanted = configSchemaUrl(version, brand);
  if (url === undefined || url === wanted) return next;
  const text = withSchema(next.text, wanted);
  return { ...parseConfig(text, brand), text, changed: true };
}

/** The words `init --modules` takes for the same choice, such as `+knowledge`. */
export function moduleWords({ ids, isOn }: ModuleChoice): string {
  return ids.map((id) => `${isOn ? '+' : '-'}${id}`).join(',');
}

/**
 * Settles what update renders without asking (#40): the config's preset, modules, stack and options, or the modules
 * and options the `modules` command chose, with format-on-edit's detected tools recorded as init records them, while
 * the module is selected and the config sets neither list, and `$schema` moved to the running kit's version where the
 * kit wrote it.
 */
export function updateSettled(run: UpdateRun, profile: StackProfile, existing: ExistingConfig): Settled {
  const { config } = existing;
  const { choice } = run;
  const options = choice?.options;
  const words = choice === undefined ? undefined : moduleWords(choice);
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
