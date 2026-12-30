import { BRAND } from '../../../core/brand.js';
import { escapeUnprintable } from '../../../core/text.js';
import { isEnvFileName, isEnvTemplateName } from '../env-files.js';
import { configFile } from '../options.js';
import type { Command } from '../shell/commands.js';
import { hasExpansion, takes, wordList, wordSet } from '../shell/syntax.js';
import { commandName } from '../shell/wrappers.js';
import { parseOptions } from './cli-options.js';
import { globMatches } from './glob-match.js';
import { HUSKY_OFF } from './git-rules.js';
import { type JudgeContext, type Rule, SAFETY_MODULE } from './judge-context.js';
import { isSearchPattern } from './search-pattern.js';
import { ask, deny, type Verdict } from './verdicts.js';

const UNKNOWN_PROGRAM = ask('The command name comes from an unquoted expansion.');
const ARRAY_PROGRAM = ask('An array or "$@" decides which command runs.');
const UNCHECKED = ask('A variable or command output decides what this command does.');
const GITHUB_DELETE = deny('Deleting repositories, releases or other GitHub resources is blocked.');
const WORLD_WRITABLE = deny('World-writable permissions are blocked.');
const SECRETS_FILE = ask('This command touches a secrets file (.env).');
const PUBLISH = ask('Publishing to a package registry is outward-facing.');
const SUDO: Verdict = { decision: 'ask', reason: 'sudo needs explicit user approval.' };

const PUBLISH_COMMANDS: ReadonlySet<string> = wordSet('publish pub unpublish deprecate dist-tag');
const STAGE_ACTIONS: ReadonlySet<string> = wordSet('approve reject');
const PRIVILEGED: ReadonlySet<string> = wordSet('sudo doas su');
const ENV_FILE_NAMES: readonly string[] = wordList('.env .envrc .env.local .env.production .env.development');
const GH_VALUES = takes('RXHfFqtp', '--repo --method --header --field --jq');

function isWorldWritable(mode: string): boolean {
  if (/^[0-7]{1,4}$/.test(mode)) return (parseInt(mode, 8) & 0o002) !== 0;
  return mode.split(',').some((clause) => {
    const who = /^[ugoa]*/.exec(clause)?.[0] ?? '';
    return /[oa]/.test(who) && /[+=][^-+=]*w/.test(clause.slice(who.length));
  });
}

/** Judges `chmod`: world-writable modes are denied. */
export const chmodRule: Rule = ({ args }) => {
  const { operands, afterDashes } = parseOptions(args);
  const mode = [...operands, ...afterDashes][0] ?? '';
  if (hasExpansion(mode)) return UNCHECKED;
  return isWorldWritable(mode) ? WORLD_WRITABLE : null;
};

/** Judges `gh`: deleting a repository or release, or any DELETE through the API, is denied. */
export const ghRule: Rule = ({ args }) => {
  const { operands, values } = parseOptions(args, GH_VALUES);
  const [group = '', action = ''] = operands;
  const methods = values.filter(([name]) => name === '-X' || name === '--method').map(([, value]) => value);
  const deletesResource = (group === 'repo' || group === 'release') && action === 'delete';
  const methodDelete = methods.some((method) => method.toUpperCase() === 'DELETE');
  if (deletesResource || (group === 'api' && methodDelete)) return GITHUB_DELETE;
  // Any word of an API call that comes from an expansion may turn out to be its method option.
  const apiWords = group === 'api' ? operands.slice(2) : [];
  return [group, action, ...methods, ...apiWords].some(hasExpansion) ? UNCHECKED : null;
};

/**
 * Judges package managers: publishing, deprecating, retagging, and approving or rejecting a staged publish ask;
 * 2FA still gates `npm stage approve`, but the guard surfaces it (#31).
 */
export const publishRule: Rule = ({ args }) => {
  const publishes = args.some((arg) => PUBLISH_COMMANDS.has(arg));
  const stages = args.includes('stage') && args.some((arg) => STAGE_ACTIONS.has(arg));
  return publishes || stages ? PUBLISH : null;
};

/** Judges variable assignments: with `blockNoVerify`, turning husky off is denied. */
export const environmentRule: Rule = ({ args, assignments }, { options }) => {
  if (!options.blockNoVerify) return null;
  const settings = [...args, ...assignments];
  if (settings.includes('HUSKY=0')) return HUSKY_OFF;
  return settings.some((setting) => setting.startsWith('HUSKY=') && hasExpansion(setting)) ? UNCHECKED : null;
};

function envGlobMatches(name: string): boolean {
  const suffix = name.slice(name.lastIndexOf('.') + 1).replace(/[*?[\]!^\\]/g, '');
  return [...ENV_FILE_NAMES, `.env.${suffix}`].some((file) => globMatches(name, file));
}

function isEnvFile(word: string): boolean {
  const file = word.replace(/\/+$/, '');
  const name = file.slice(Math.max(file.lastIndexOf('/'), file.lastIndexOf(':'), file.lastIndexOf('=')) + 1);
  const lower = name.toLowerCase();
  if (isEnvTemplateName(lower)) return false;
  if (isEnvFileName(lower)) return true;
  return lower.startsWith('.') && /[*?[]/.test(lower) && envGlobMatches(lower);
}

/**
 * Asks before any command that names a `.env`, `.env.*` or `.envrc` file at any depth, templates aside, and before
 * a bare assignment of one, since later commands can use the variable. A search pattern that only matches such a name
 * as a glob is no file name.
 */
export const secretsFileRule: Rule = (command, { searches }) => {
  const { program, args, redirects, assignments } = command;
  const named = args.some(
    (arg, index) => isEnvFile(arg) && !(searches && isSearchPattern(command, index + 1)),
  );
  const assigned = program === '' ? assignments : [];
  return named || [...redirects, ...assigned].some(isEnvFile) ? SECRETS_FILE : null;
};

/** Asks before sudo, doas and su. */
export const sudoRule: Rule = ({ wrappers }) =>
  wrappers.some((wrapper) => PRIVILEGED.has(wrapper)) ? SUDO : null;

/** Asks when the program itself comes from an unquoted expansion, or from an array, quoted or not. */
export const unknownProgramRule: Rule = ({ splitProgram, arrayProgram }) => {
  if (splitProgram) return UNKNOWN_PROGRAM;
  return arrayProgram ? ARRAY_PROGRAM : null;
};

function matchesDenied(command: Command, denied: string): boolean {
  const [program = '', ...words] = denied.trim().split(/\s+/);
  if (program === '' || command.program !== commandName(program)) return false;
  let next = 0;
  for (const arg of command.args) if (arg === words[next]) next += 1;
  return next >= words.length;
}

/** Denies a command the project lists in `denyCommands`: its program, then its words in order among the arguments. */
export function denyCommandsRule(command: Command, { options }: JudgeContext): Verdict | null {
  const denied = options.denyCommands.find((entry) => matchesDenied(command, entry));
  if (denied === undefined) return null;
  const shown = escapeUnprintable(denied.trim());
  return deny(`"${shown}" is denied by options.${SAFETY_MODULE}.denyCommands in ${configFile(BRAND)}.`);
}
