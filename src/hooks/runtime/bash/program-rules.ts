import { escapeUnprintable } from '../../../core/text.js';
import { isEnvFileName } from '../env-files.js';
import { configFile, SAFETY_MODULE } from '../options.js';
import type { Command } from '../shell/commands.js';
import { hasExpansion, takes, wordList, wordSet } from '../shell/syntax.js';
import { commandName } from '../shell/wrappers.js';
import { allOperands, parseOptions, valuesOf } from './cli-options.js';
import { globMatches, isGlob } from './glob-match.js';
import { huskyVerdict } from './git-rules.js';
import type { JudgeContext, Rule } from './judge-context.js';
import { isSearchPattern } from './search-pattern.js';
import { ask, deny, UNCHECKED, type Verdict } from './verdicts.js';

const UNKNOWN_PROGRAM = ask('The command name comes from an unquoted expansion.');
const ARRAY_PROGRAM = ask('An array or "$@" decides which command runs.');
const GITHUB_DELETE = deny('Deleting repositories, releases or other GitHub resources is blocked.');
const WORLD_WRITABLE = deny('World-writable permissions are blocked.');
const SECRETS_FILE = ask('This command touches a secrets file (.env).');
const PUBLISH = ask('Publishing to a package registry is outward-facing.');
const SUDO: Verdict = { decision: 'ask', reason: 'sudo needs explicit user approval.' };

const PUBLISH_COMMANDS: ReadonlySet<string> = wordSet('publish pub unpublish deprecate dist-tag');
const STAGE_ACTIONS: ReadonlySet<string> = wordSet('approve reject');
const PRIVILEGED: ReadonlySet<string> = wordSet('sudo doas su');
const ENV_FILE_NAMES: readonly string[] = wordList('.env .envrc .env.local .env.production .env.development');
const GH_VALUES = takes('RXHfFqtp', 'repo method header field jq');

function isWorldWritable(mode: string): boolean {
  if (/^[0-7]{1,4}$/.test(mode)) return (parseInt(mode, 8) & 0o002) !== 0;
  return mode.split(',').some((clause) => {
    const who = /^[ugoa]*/.exec(clause)?.[0] ?? '';
    return /[oa]/.test(who) && /[+=][^-+=]*w/.test(clause.slice(who.length));
  });
}

/** Judges `chmod`: world-writable modes are denied. */
export function chmodRule({ args }: Command): Verdict | null {
  const [mode = ''] = allOperands(parseOptions(args));
  if (hasExpansion(mode)) return UNCHECKED;
  return isWorldWritable(mode) ? WORLD_WRITABLE : null;
}

// An API address whose values the line shows is judged written out.
function openWords({ args, known }: Command, group: string, action: string): string[] {
  return group === 'api' && known[args.indexOf(action)] === true ? [] : [group, action];
}

/** Judges `gh`: deleting a repository or release, or any DELETE through the API, is denied. */
export function ghRule(command: Command): Verdict | null {
  const options = parseOptions(command.args, GH_VALUES);
  const { operands } = options;
  const [group = '', action = ''] = operands;
  const methods = valuesOf(options, ['-X', '--method']);
  const deletesResource = (group === 'repo' || group === 'release') && action === 'delete';
  const methodDelete = methods.some((method) => method.toUpperCase() === 'DELETE');
  if (deletesResource || (group === 'api' && methodDelete)) return GITHUB_DELETE;
  // Any word of an API call that comes from an expansion may turn out to be its method option.
  const apiWords = group === 'api' ? operands.slice(2) : [];
  return [...openWords(command, group, action), ...methods, ...apiWords].some(hasExpansion)
    ? UNCHECKED
    : null;
}

/**
 * Asks before a package manager publishes, deprecates or retags, or settles a staged publish.
 * For `npm stage approve` npm wants a second factor anyway. The user should still see it coming.
 */
export function publishRule({ args }: Command): Verdict | null {
  const publishes = args.some((arg) => PUBLISH_COMMANDS.has(arg));
  const stages = args.includes('stage') && args.some((arg) => STAGE_ACTIONS.has(arg));
  return publishes || stages ? PUBLISH : null;
}

/** Judges variable assignments: with `blockNoVerify`, turning husky off is denied. */
export function environmentRule({ args, assignments }: Command, { options }: JudgeContext): Verdict | null {
  return options.blockNoVerify ? huskyVerdict([...args, ...assignments]) : null;
}

function envGlobMatches(name: string): boolean {
  const suffix = name.slice(name.lastIndexOf('.') + 1).replace(/[*?[\]!^\\]/g, '');
  return [...ENV_FILE_NAMES, `.env.${suffix}`].some((file) => globMatches(name, file));
}

function isEnvFile(word: string): boolean {
  const file = word.replace(/\/+$/, '');
  const name = file.slice(Math.max(file.lastIndexOf('/'), file.lastIndexOf(':'), file.lastIndexOf('=')) + 1);
  const lower = name.toLowerCase();
  return isEnvFileName(lower) || (lower.startsWith('.') && isGlob(lower) && envGlobMatches(lower));
}

/**
 * Asks before any command that names a secrets file such as `.env`, at any depth, templates aside.
 * A bare assignment of one asks too, since later commands can use the variable.
 * A search pattern that only matches such a name as a glob is no file name.
 */
export function secretsFileRule(command: Command, { searches }: JudgeContext): Verdict | null {
  const { program, args, redirects, assignments } = command;
  const named = args.some(
    (arg, index) => isEnvFile(arg) && !(searches && isSearchPattern(command, index + 1)),
  );
  const assigned = program === '' ? assignments : [];
  return named || [...redirects, ...assigned].some(isEnvFile) ? SECRETS_FILE : null;
}

/** Asks before sudo, doas and su. */
export const sudoRule: Rule = ({ wrappers }) =>
  wrappers.some((wrapper) => PRIVILEGED.has(wrapper)) ? SUDO : null;

/** Asks when the program itself comes from an unquoted expansion, or from an array, quoted or not. */
export function unknownProgramRule({ splitProgram, arrayProgram }: Command): Verdict | null {
  if (splitProgram) return UNKNOWN_PROGRAM;
  return arrayProgram ? ARRAY_PROGRAM : null;
}

const splitEntries = new Map<string, string[]>();

// Each entry is split once, however many commands a line holds.
function wordsOf(entry: string): string[] {
  const words = splitEntries.get(entry) ?? wordList(entry);
  splitEntries.set(entry, words);
  return words;
}

function matchesDenied({ program, args }: Command, words: readonly string[]): boolean {
  if (program !== commandName(words[0] ?? '')) return false;
  let next = 1;
  for (const arg of args) if (arg === words[next]) next += 1;
  return next >= words.length;
}

/** Denies a command the project lists in `denyCommands`: its program, then its words in order among the arguments. */
export function denyCommandsRule(command: Command, { options }: JudgeContext): Verdict | null {
  const denied = options.denyCommands.find((entry) => matchesDenied(command, wordsOf(entry)));
  if (denied === undefined) return null;
  const shown = escapeUnprintable(denied.trim());
  return deny(`"${shown}" is denied by options.${SAFETY_MODULE}.denyCommands in ${configFile()}.`);
}
