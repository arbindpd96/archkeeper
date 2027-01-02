import { BRAND, type Brand } from './brand.js';
import {
  composeShape,
  CONFIG_VERSION,
  configSchema,
  modulesShape,
  type ProjectConfig,
} from './config-schema.js';
import { ConfigError, type ProblemReport } from './errors.js';
import { checkSchema, jsonPath } from './issues.js';
import { isRecord, parseJson } from './json.js';
import { inConfigFormat } from './migrate/config-format.js';
import { SEMVER } from './version.js';

const CONFIG_SCHEMA = 'schema/config.schema.json';
const SCHEMA_CDN = 'https://cdn.jsdelivr.net/npm/';

/** A project config together with the warnings about keys the kit does not know. */
export interface ParsedConfig {
  /** The format of the text as read, other than `WRITTEN_CONFIG_VERSION` while a migration is due. */
  readonly format: number;
  /** The text in the format the kit writes, which is the text as read unless a migration is due. */
  readonly current: string;
  /** Whether the text as read took the commands from the plugin, as projects could until 0.4.0 (ADR-0024). */
  readonly fromPlugin: boolean;
  /** The object `current` holds, every key the user wrote included. */
  readonly raw: Readonly<Record<string, unknown>>;
  readonly config: ProjectConfig;
  readonly warnings: readonly ProblemReport[];
}

/** The project-relative path of the config file. */
export function configPath(brand: Brand = BRAND): string {
  return `${brand.stateDir}/config.json`;
}

/**
 * The `$schema` of a new config: the schema of this kit version on a public CDN.
 * Editors fetch it; the kit never does (ADR-0018).
 */
export function configSchemaUrl(version: string, brand: Brand = BRAND): string {
  return `${SCHEMA_CDN}${brand.npmName}@${version}/${CONFIG_SCHEMA}`;
}

/** The kit version in a `$schema` that the kit wrote, or undefined for any other value, which is the user's. */
export function kitSchemaVersion(url: string, brand: Brand = BRAND): string | undefined {
  const suffix = `/${CONFIG_SCHEMA}`;
  if (!url.startsWith(SCHEMA_CDN) || !url.endsWith(suffix)) return undefined;
  const pinned = url.slice(SCHEMA_CDN.length, -suffix.length);
  const at = pinned.lastIndexOf('@');
  const version = pinned.slice(at + 1);
  const named = [brand.npmName, ...brand.legacySlugs].includes(pinned.slice(0, at));
  return named && SEMVER.test(version) ? version : undefined;
}

function unknownKeys(value: unknown, known: readonly string[], path: readonly string[]): string[] {
  if (!isRecord(value)) return [];
  return Object.keys(value)
    .filter((key) => !known.includes(key))
    .map((key) => jsonPath([...path, key]));
}

function unknownKeyWarnings(raw: Record<string, unknown>, file: string): ProblemReport[] {
  const locations = [
    ...unknownKeys(raw, Object.keys(configSchema.shape), []),
    ...unknownKeys(raw.modules, Object.keys(modulesShape), ['modules']),
    ...unknownKeys(raw.compose, Object.keys(composeShape), ['compose']),
  ];
  return locations.map((location) => ({
    file,
    location,
    problem: 'is not a known key, so it is ignored',
    hint: `remove it, or check its spelling against ${CONFIG_SCHEMA}`,
  }));
}

function refuseNewerVersion(raw: Record<string, unknown>, file: string, brand: Brand): void {
  const { version } = raw;
  if (typeof version !== 'number' || !Number.isInteger(version) || version <= CONFIG_VERSION) return;
  throw new ConfigError({
    file,
    location: 'version',
    problem: `${String(version)} is newer than this ${brand.displayName} understands (${String(CONFIG_VERSION)})`,
    hint: `upgrade ${brand.displayName} (npx ${brand.npmName}@latest) and run it again`,
  });
}

function rawConfig(text: string, file: string): Record<string, unknown> {
  const parsed = parseJson(text);
  if (!parsed.ok) throw new ConfigError({ file, ...parsed.finding });
  if (isRecord(parsed.value)) return parsed.value;
  throw new ConfigError({
    file,
    location: '',
    problem: 'must be a JSON object',
    hint: `see ${CONFIG_SCHEMA}`,
  });
}

/**
 * Parses and validates the project config; an older format is migrated in memory first.
 * Throws ConfigError for what the kit cannot use, a config of a newer kit included. Unknown keys become warnings.
 */
export function parseConfig(text: string, brand: Brand = BRAND): ParsedConfig {
  const file = configPath(brand);
  const written = rawConfig(text, file);
  refuseNewerVersion(written, file, brand);
  const { version = 1 } = written;
  const migrated = inConfigFormat(text, written);
  if (!migrated.ok) throw new ConfigError({ file, ...migrated.finding });
  const current = migrated.text;
  const raw = current === text ? written : rawConfig(current, file);
  const checked = checkSchema(configSchema, raw, CONFIG_SCHEMA);
  if (!checked.ok) throw new ConfigError({ file, ...checked.finding });
  const [format, fromPlugin] = [version as number, written.skills === 'plugin'];
  return { format, current, fromPlugin, raw, config: checked.data, warnings: unknownKeyWarnings(raw, file) };
}
