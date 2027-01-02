import { findNodeAtLocation } from 'jsonc-parser';
import { CHECK_RULES, checkRule, detectedChecks, PERMISSIONS } from '../core/check-commands.js';
import { npxLine } from '../core/command-words.js';
import { configPath } from '../core/config.js';
import { PACKAGE_JSON } from '../core/detect-node.js';
import type { Found } from '../core/doctor/install.js';
import { UsageError } from '../core/errors.js';
import { lenientRoot, parseJson } from '../core/json.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { moduleOptions } from '../core/options.js';
import { checkFolders, CHECKS_OPTION, GUARDS, hasBashGuard, RELAXED } from '../core/relaxed-rules.js';
import { safetyGaps } from '../core/safety-gaps.js';
import { recordOf, type StackProfile } from '../core/stack-profile.js';
import { countedBlanks, isStringList, quoted } from '../core/text.js';
import { isAgentShell } from './context.js';
import type { InitRun } from './init-run.js';
import type { Settled } from './init-tools.js';
import type { ConfigAnswers } from './project-config.js';
import { textAt } from './project-files.js';
import type { Planned, Run } from './run.js';

const CLASSIFY_ALL = JSON.stringify({ autoMode: { classifyAllShell: true } });

const BASH_GUARD = 'guard-bash';
const MOST_SHOWN = 500;

type ChecksRun = Pick<Run, 'session' | 'rootReal' | 'brand' | 'asking'>;

/**
 * The check commands `--permissions relaxed` records (ADR-0023, limit 2): those detection finds now, in place of any
 * the config had. Refused while the run leaves guard-bash out, which keeps asking about them in other folders.
 */
export function checkCommandOptions(
  run: InitRun,
  { resolution, options, stack }: Settled,
  profile: StackProfile,
): ConfigAnswers['options'] {
  if (run.flags.permissions !== RELAXED) return undefined;
  const manifests = resolution.modules.map((kit) => kit.manifest);
  if (!hasBashGuard(manifests, options)) {
    throw new UsageError({
      file: '--permissions',
      location: '',
      problem: 'relaxed needs guard-bash, which this run leaves out',
      hint: `take the ${GUARDS} module out of modules.remove and guard-bash out of its optOut, or choose normal`,
    });
  }
  return { [GUARDS]: { [CHECKS_OPTION]: detectedChecks(profile, stack) } };
}

function allowed(settings: string | null | undefined): Set<unknown> {
  const root = lenientRoot(settings ?? undefined);
  const list = root === undefined ? undefined : findNodeAtLocation(root, ['permissions', 'allow']);
  return new Set((list?.children ?? []).map((rule): unknown => rule.value));
}

/** The recorded check commands that the settings let run without a prompt once the plan is applied. */
function allowedChecks({ rootReal }: Pick<Run, 'rootReal'>, { plan, next }: Planned): string[] {
  const text = plan.writes.get(SETTINGS_FILE);
  const recorded = next.config.options[GUARDS]?.[CHECKS_OPTION];
  if (!isStringList(recorded)) return [];
  const after = allowed(typeof text === 'string' ? text : textAt(rootReal, SETTINGS_FILE));
  return recorded.filter((command) => {
    const rule = checkRule(command);
    return CHECK_RULES.includes(rule) && after.has(rule);
  });
}

/** Those of {@link allowedChecks} whose rules are not in the settings yet. */
function newChecks(run: ChecksRun, planned: Planned): string[] {
  const checks = allowedChecks(run, planned);
  if (checks.length === 0) return [];
  const before = allowed(textAt(run.rootReal, SETTINGS_FILE));
  return checks.filter((command) => !before.has(checkRule(command)));
}

// Read as detection and npm read it, so that of a name given twice the script that runs is the one shown.
function scriptsIn(rootReal: string): Readonly<Record<string, unknown>> {
  const parsed = parseJson(textAt(rootReal, PACKAGE_JSON) ?? '');
  const manifest = parsed.ok ? recordOf(parsed.value) : undefined;
  return recordOf(manifest?.scripts) ?? {};
}

function shortBody(body: string): string {
  const text = countedBlanks(body);
  const more = text.length - MOST_SHOWN;
  if (more <= 0) return quoted(text);
  return `${quoted(text.slice(0, MOST_SHOWN))} and ${String(more)} MORE CHARACTERS, read them in the file`;
}

// A package manager may run the scripts named pre and post it as well, so they are shown with it.
function scriptsOf(command: string, scripts: Readonly<Record<string, unknown>>): string {
  const [, run, script = ''] = command.split(' ');
  if (run !== 'run') return "the tool itself, with this project's settings";
  const bodies = [`pre${script}`, script, `post${script}`].flatMap((name) => {
    const body = scripts[name];
    return typeof body === 'string' ? [`${name}: ${shortBody(body)}`] : [];
  });
  return bodies.length === 0
    ? `${PACKAGE_JSON} has no such script now`
    : `${PACKAGE_JSON} ${bodies.join(', ')}`;
}

/** INS-10 for allowed commands whose script is gone, which update says too. */
export function lostScriptFindings(run: Pick<Run, 'rootReal' | 'brand'>, planned: Planned): Found[] {
  const scripts = scriptsIn(run.rootReal);
  const lost = allowedChecks(run, planned).filter((command) => {
    const [, script] = command.split(' run ');
    return script !== undefined && typeof scripts[script] !== 'string';
  });
  if (lost.length === 0) return [];
  const problem = `${lost.map(quoted).join(', ')} may run without asking, but ${PACKAGE_JSON} has no such script.`;
  const why = "with Yarn, it then runs a package's program of that name.";
  const fix = `run ${npxLine('setup', '--permissions', RELAXED)}, which looks for the commands anew.`;
  return [{ id: 'INS-10', severity: 'warn', file: configPath(run.brand), line: null, problem, why, fix }];
}

/**
 * What a plan prints before it lets commands run without a prompt (ADR-0023, limit 9).
 * It names the folders even when no command is new, since nothing records which were there before.
 * A run that names the preset (`byName`) shows every command again, since a script may have changed.
 */
export function newCheckWarnings(run: ChecksRun, planned: Planned, byName: boolean): string[] {
  const standing = allowedChecks(run, planned);
  const checks = byName ? standing : newChecks(run, planned);
  if (standing.length > 0 && planned.next.config.options[PERMISSIONS]?.preset !== RELAXED) {
    const rules = standing.map(checkRule).join(', ');
    return [
      `${rules} stay in ${SETTINGS_FILE}: no record says that the kit wrote them, so delete them yourself unless they are yours`,
    ];
  }
  const folders = checkFolders(planned.next.config.options[GUARDS]).map(quoted).join(', ');
  if (checks.length === 0) {
    return [
      ...(folders === '' || standing.length === 0
        ? []
        : [`relaxed lets Claude run the confirmed commands without asking in ${folders} too`]),
      ...lostScriptFindings(run, planned).map(({ problem, fix }) => `${problem} If it stays so, ${fix}`),
    ];
  }
  const scripts = scriptsIn(run.rootReal);
  const places = folders === '' ? '' : ` and in ${folders}`;
  return [
    ...checks.map(
      (command) =>
        `relaxed lets Claude run ${quoted(command)} without asking (${scriptsOf(command, scripts)})`,
    ),
    `this holds in the project folder${places}, also after someone changes what a script does`,
    `${BASH_GUARD} asks anywhere else, and it needs Node.js: for a teammate without it, the rules hold in every folder`,
    `the rules are in ${SETTINGS_FILE}, which you commit, so they hold for every teammate who trusts this folder`,
    `in auto mode, the classifier no longer sees these commands; to have it check them again, add this to your own ~/.claude/settings.json: ${CLASSIFY_ALL}`,
  ];
}

// The commands are the agent's own, so its shell can give no yes to them, not by a flag and not on a terminal.
function refuseAgent({ brand }: ChecksRun, checks: readonly string[], byName: boolean): void {
  if (!isAgentShell()) return;
  const line = byName ? npxLine('setup', '--permissions', RELAXED) : npxLine('update');
  throw new UsageError({
    file: configPath(brand),
    location: `options.${PERMISSIONS}.preset`,
    problem: `would let ${checks.map(quoted).join(', ')} run without asking, and this shell belongs to a coding agent; nothing was changed`,
    hint: `run ${line} in your own terminal`,
    run: [line],
  });
}

// The modules may have guard-bash on while the settings lack its hook, change it or turn every hook off.
function refuseUnguarded({ session, brand }: ChecksRun, { plan }: Planned): void {
  const safety = session.catalog.modules.get(GUARDS)?.manifest;
  const settings = plan.writes.get(SETTINGS_FILE);
  if (safety === undefined || typeof settings !== 'string') return;
  const options = moduleOptions(undefined, safety);
  const gaps = safetyGaps({ safety, options, settings, lock: plan.lock }, brand);
  if (!gaps.some(({ name, why }) => name === BASH_GUARD && why !== 'shared')) return;
  throw new UsageError({
    file: SETTINGS_FILE,
    location: '',
    problem: `does not run ${BASH_GUARD} as the kit registers it, and relaxed needs it; nothing was changed`,
    hint: `run ${npxLine('check')}, which says how to turn it on again, or choose normal`,
    run: [npxLine('check')],
  });
}

/**
 * Asks, defaulting to no, before the first rule is written that lets a command run without a prompt.
 * A scripted run says yes only by naming the preset (`byName`), never by `--yes` alone (ADR-0023, limit 6).
 * In a shell that an agent started, nothing counts as a yes.
 */
export async function goOnWithChecks(run: ChecksRun, planned: Planned, byName: boolean): Promise<boolean> {
  const checks = newChecks(run, planned);
  if (checks.length === 0) return true;
  refuseAgent(run, checks, byName);
  refuseUnguarded(run, planned);
  const { interactive, prompter } = run.asking;
  const these = checks.length === 1 ? 'this command' : `these ${String(checks.length)} commands`;
  if (interactive) return (await prompter.confirm(`Let Claude run ${these} without asking?`, false)) === true;
  if (byName) return true;
  const inScript = npxLine('setup', '--yes', '--permissions', RELAXED);
  throw new UsageError({
    file: configPath(run.brand),
    location: `options.${PERMISSIONS}.preset`,
    problem: `is relaxed, which would let ${checks.map(quoted).join(', ')} run without asking, and nobody has said yes to that here`,
    hint: `run ${npxLine('update')} in a terminal, or ${inScript}`,
    run: [npxLine('update'), inScript],
  });
}
