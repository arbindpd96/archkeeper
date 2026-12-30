import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import type { ProjectConfig } from '../core/config-schema.js';
import type { Found } from '../core/doctor/install.js';
import type { Catalog } from '../core/loader.js';
import type { Lock } from '../core/lock.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { permissionKey } from '../core/render-json.js';
import { PERMISSIONS } from './init-permissions.js';
import type { InitRun, Planned } from './init-run.js';

const FOR_EVERYONE =
  'strict applies to everyone who uses this project: each person needs Node.js and Claude Code 2.1.295 or later. ' +
  'Without Node.js, Claude Code may refuse every shell command and every edit';
const IGNORED = `options.${PERMISSIONS}.preset is strict, but modules.remove leaves out the ${PERMISSIONS} module, so the preset has no effect`;
const IGNORED_FIX = `run modules enable ${PERMISSIONS}, or delete the option`;

type PresetRun = Pick<InitRun, 'session' | 'brand'>;

function saysStrict(config: ProjectConfig | undefined): boolean {
  return config?.options[PERMISSIONS]?.preset === 'strict';
}

function ownsAskRules(lock: Lock | undefined, catalog: Catalog): boolean {
  const rules = catalog.modules.get(PERMISSIONS)?.manifest.permissions.ask ?? [];
  const owned = lock?.json.get(SETTINGS_FILE);
  return rules.some((rule) => owned?.has(permissionKey('ask', rule)) === true);
}

function isIgnored({ next, modules }: Pick<Planned, 'next' | 'modules'>): boolean {
  return saysStrict(next.config) && !modules.includes(PERMISSIONS);
}

/**
 * What init, update and modules say about the strict preset (ADR-0023): that it binds the whole team, when the run
 * turns it on, and that it has no effect while the config leaves its module out.
 */
export function presetWarnings({ session, brand }: PresetRun, planned: Planned): string[] {
  if (isIgnored(planned)) return [`${configPath(brand)}: ${IGNORED}; ${IGNORED_FIX}`];
  const wasOn = saysStrict(planned.existing?.config) && ownsAskRules(planned.previousLock, session.catalog);
  return saysStrict(planned.next.config) && !wasOn ? [FOR_EVERYONE] : [];
}

/** Init removes nothing, so the ask rules of a strict project stay when it leaves that preset; this says so. */
export function rulesKeptWarnings({ session }: PresetRun, planned: Planned): string[] {
  const isOn = saysStrict(planned.next.config) && planned.modules.includes(PERMISSIONS);
  if (isOn || !ownsAskRules(planned.plan.lock, session.catalog)) return [];
  return [`the ask rules of the strict preset stay in ${SETTINGS_FILE} until you run update`];
}

/** INS-10 for a config that says strict and leaves out the module that would act on it. */
export function ignoredPresetFindings(planned: Planned, brand: Brand): Found[] {
  if (!isIgnored(planned)) return [];
  const why = 'the config promises more questions than Claude Code asks.';
  return [
    {
      id: 'INS-10',
      severity: 'warn',
      file: configPath(brand),
      line: null,
      problem: `${IGNORED}.`,
      why,
      fix: `${IGNORED_FIX}.`,
    },
  ];
}
