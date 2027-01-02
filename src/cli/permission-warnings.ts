import { detectedChecks, PERMISSIONS } from '../core/check-commands.js';
import { npxLine } from '../core/command-words.js';
import { configPath } from '../core/config.js';
import type { ProjectConfig } from '../core/config-schema.js';
import type { Found } from '../core/doctor/install.js';
import type { Catalog } from '../core/loader.js';
import type { Lock } from '../core/lock.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { CHECKS_OPTION, GUARDS, RELAXED } from '../core/relaxed-rules.js';
import { permissionKey } from '../core/render-json.js';
import type { Row } from './look/blocks.js';
import { lostScriptFindings } from './relaxed-checks.js';
import type { Planned, Run } from './run.js';

const FOR_EVERYONE =
  'everyone who uses this project: each person needs Node.js and Claude Code 2.1.295 or later. ' +
  'Without Node.js, Claude Code refuses every shell command and every edit';
const NO_RULE = `relaxed lets no command run without asking here: it needs guard-bash on and a check command in options.${GUARDS}.${CHECKS_OPTION}, which ${npxLine('setup', '--permissions', RELAXED)} records`;
const NO_CHECK_HERE = `${RELAXED} changes nothing in this project: it lets only a few common checks run without asking, such as "npm run test", and there is none here. So Claude asks as often as with normal`;
const IGNORED_FIX = `run ${npxLine('parts', 'on', PERMISSIONS)}, or delete the option`;

// `$defaults` keeps the built-in rules, and a soft rule still lets through what the person clearly asks for (ADR-0023).
const SOFT_DENY = [
  '$defaults',
  'Pushing, publishing, releasing or sending files to another machine needs an explicit request',
];
const AUTO_MODE =
  'Only if you use auto mode: strict asks about the plain form of each command. This rule also tells auto mode to be ' +
  "careful with the other forms, in all your projects; it is no guarantee, and pushes to the project's own " +
  'repository may still go through. Add it to ~/.claude/settings.json yourself. If your settings already have an ' +
  "autoMode section, don't paste a second one: add its soft_deny list there, or only the second entry if you have " +
  'that list already: ' +
  JSON.stringify({ autoMode: { soft_deny: SOFT_DENY } });

type PresetRun = Pick<Run, 'session' | 'brand'>;

const IGNORED_WHY: Readonly<Record<string, string>> = {
  strict: 'the config promises more questions than Claude Code asks.',
  [RELAXED]: 'the config promises fewer questions than Claude Code asks.',
};

function presetOf(config: ProjectConfig | undefined): unknown {
  return config?.options[PERMISSIONS]?.preset;
}

function saysStrict(config: ProjectConfig | undefined): boolean {
  return presetOf(config) === 'strict';
}

function ownsAskRules(lock: Lock | undefined, catalog: Catalog): boolean {
  const rules = catalog.modules.get(PERMISSIONS)?.manifest.permissions.ask ?? [];
  const owned = lock?.json.get(SETTINGS_FILE);
  return rules.some((rule) => owned?.has(permissionKey('ask', rule)) === true);
}

function isOn({ next, modules }: Planned, preset: string): boolean {
  return presetOf(next.config) === preset && modules.includes(PERMISSIONS);
}

// What a config says that chooses strict or relaxed and leaves out the module that would act on it.
function ignored({ next, modules }: Planned): { readonly problem: string; readonly why: string } | undefined {
  const preset = String(presetOf(next.config));
  const why = Object.hasOwn(IGNORED_WHY, preset) ? IGNORED_WHY[preset] : undefined;
  if (why === undefined || modules.includes(PERMISSIONS)) return undefined;
  const problem = `options.${PERMISSIONS}.preset is ${preset}, but the ${PERMISSIONS} part is off, so the preset has no effect`;
  return { problem, why };
}

function allowsNothing(planned: Planned): boolean {
  const entries = planned.tree.get(SETTINGS_FILE) ?? [];
  return isOn(planned, RELAXED) && !entries.some(({ module }) => module === PERMISSIONS);
}

function turnsStrictOn(planned: Planned, catalog: Catalog): boolean {
  if (!isOn(planned, 'strict')) return false;
  return !(saysStrict(planned.existing?.config) && ownsAskRules(planned.previousLock, catalog));
}

/** The Next step of a run that turns strict on: a rule for auto mode, which only the person's own settings can hold. */
export function autoModeSteps({ session }: Pick<PresetRun, 'session'>, planned: Planned): string[] {
  return turnsStrictOn(planned, session.catalog) ? [AUTO_MODE] : [];
}

/**
 * Says that strict binds the whole team, or what relaxed still needs (ADR-0023).
 * Either has no effect while the config leaves its module out, which this says too.
 */
export function presetWarnings({ session, brand }: PresetRun, planned: Planned, hasRow = false): string[] {
  const off = ignored(planned);
  if (off !== undefined) return [`${configPath(brand)}: ${off.problem}; ${IGNORED_FIX}`];
  if (allowsNothing(planned)) {
    return [detectedChecks(planned.profile, planned.stack).length === 0 ? NO_CHECK_HERE : NO_RULE];
  }
  return !hasRow && turnsStrictOn(planned, session.catalog) ? [`strict applies to ${FOR_EVERYONE}`] : [];
}

/** What {@link presetWarnings} says of strict, as a row of the plan that a person reads; no row where it stays as it is. */
export function strictRows({ session }: Pick<PresetRun, 'session'>, planned: Planned): Row[] {
  const isNew = turnsStrictOn(planned, session.catalog);
  return isNew ? [{ label: 'Strict', role: 'look', text: `for ${FOR_EVERYONE}.` }] : [];
}

/** Init removes nothing, so the ask rules of a strict project stay when it leaves that preset; this says so. */
export function rulesKeptWarnings({ session }: PresetRun, planned: Planned): string[] {
  if (isOn(planned, 'strict') || !ownsAskRules(planned.plan.lock, session.catalog)) return [];
  return [`the ask rules of the strict preset stay in ${SETTINGS_FILE} until you run update`];
}

/**
 * INS-10 for a config that says strict or relaxed and leaves out the module that would act on it.
 * Otherwise one INS-10 that names the commands relaxed allows whose script is gone.
 */
export function presetFindings(run: Pick<Run, 'rootReal' | 'brand'>, planned: Planned): Found[] {
  const off = ignored(planned);
  if (off === undefined) return lostScriptFindings(run, planned);
  return [
    {
      id: 'INS-10',
      severity: 'warn',
      file: configPath(run.brand),
      line: null,
      problem: `${off.problem}.`,
      why: off.why,
      fix: `${IGNORED_FIX}.`,
    },
  ];
}
