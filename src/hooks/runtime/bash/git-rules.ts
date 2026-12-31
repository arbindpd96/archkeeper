import type { Command } from '../shell/commands.js';
import { hasExpansion, takes, type ValueOptions, wordSet } from '../shell/syntax.js';
import {
  allOperands,
  forces,
  hasLong,
  isSet,
  parseOptions,
  type ParsedOptions,
  valuesOf,
} from './cli-options.js';
import { type ConfigEntry, configEntry, configVerdict } from './git-config.js';
import { branchDiscards, checkoutDiscards, restoreDiscards, switchDiscards } from './git-worktree-rules.js';
import type { JudgeContext } from './judge-context.js';
import { DISCARDS_WORK, UNCHECKED_GIT, ask, deny, type Verdict } from './verdicts.js';

const NO_VERIFY = deny('--no-verify skips the quality gates. Fix the failing check instead.');
const HUSKY_OFF = deny('HUSKY=0 skips the quality gates. Fix the failing check instead.');
const FORCE_PUSH = deny('Plain force-push is blocked. Use --force-with-lease on a feature branch.');
const FORCE_MAIN = deny('Force-pushing main/master is blocked.');
const LEASE_UNNAMED = ask(
  'This leased force-push names no branch, so it rewrites the current one, perhaps main.',
);
const REMOTE_DELETE = deny('Deleting or mirroring remote branches is blocked.');
const OUTSIDE_REPO = ask('This git command can write files or read outside the repo.');
const RUNS_PAGER = ask('git grep -O runs the program it names on the matches.');
const RUNS_ARGUMENT = ask('This git command runs a program its arguments name.');

const GLOBAL_VALUE_OPTIONS: ReadonlySet<string> = wordSet(
  '-C -c --git-dir --work-tree --namespace --config-env',
);
const PUSH_VALUES: ValueOptions = takes('o', 'push-option repo receive-pack exec');
const COMMIT_VALUES: ValueOptions = takes(
  'mFCct',
  `
  message file author date template reuse-message reedit-message fixup squash trailer cleanup
  pathspec-from-file
`,
);
const GREP_VALUES: ValueOptions = takes('efABCm', 'max-count threads context max-depth');
const CONFIG_VALUES: ValueOptions = takes('f', 'file blob type default comment value');

type GitJudge = (options: ParsedOptions, command: Command, context: JudgeContext) => Verdict | null;

/** git's options before its subcommand: config entries, `--exec-path=<dir>`, the `-C` folder, then the rest. */
export interface GlobalOptions {
  readonly configs: ConfigEntry[];
  readonly execPath: boolean;
  /** The folder `-C` makes git start in, relative to the one before; empty without one. */
  readonly folder: string;
  readonly subcommand: string;
  readonly rest: string[];
}

// `-c key=value` sets a value; `--config-env key=VAR` and `--config-env=key=VAR` take it from a variable.
function configOf(option: string, next: string | undefined): ConfigEntry | undefined {
  if (option === '-c' || option === '--config-env') {
    return next === undefined ? undefined : configEntry(next, option !== '-c');
  }
  const fromEnvironment = /^--config-env=(.*)$/.exec(option)?.[1];
  return fromEnvironment === undefined ? undefined : configEntry(fromEnvironment, true);
}

/** A path as seen from `folder`, which is empty for the folder the command itself runs in. */
export function joinFolder(folder: string, next: string): string {
  return folder === '' || next.startsWith('/') ? next : `${folder}/${next}`;
}

/** Splits a git invocation's arguments into its global options, its subcommand and the subcommand's arguments. */
export function globalOptions(args: readonly string[]): GlobalOptions {
  const configs: ConfigEntry[] = [];
  let execPath = false;
  let folder = '';
  let index = 0;
  for (let option = args[index]; option?.startsWith('-') === true; option = args[index]) {
    const config = configOf(option, args[index + 1]);
    if (config !== undefined) configs.push(config);
    if (option === '-C') folder = joinFolder(folder, args[index + 1] ?? '');
    // `--exec-path=<dir>` runs git's own programs from that folder; without a value it only prints the path.
    execPath ||= option.startsWith('--exec-path=');
    index += GLOBAL_VALUE_OPTIONS.has(option) ? 2 : 1;
  }
  return { configs, execPath, folder, subcommand: args[index] ?? '', rest: args.slice(index + 1) };
}

function destinationOf(refspec: string): string {
  return refspec.slice(refspec.lastIndexOf(':') + 1).replace(/^\+?(refs\/heads\/)?/, '');
}

const targetsMainBranch = (refspec: string): boolean => ['main', 'master'].includes(destinationOf(refspec));
const targetsCurrentBranch = (refspec: string): boolean => /^(?:HEAD|@)?$/.test(destinationOf(refspec));

// The first operand names the remote; with no refspec after it, or HEAD or @, git pushes the current branch.
function leasedPushVerdict(options: ParsedOptions, refspecs: readonly string[]): Verdict | null {
  const leased = hasLong(options, '--force-with-lease', 9) || hasLong(options, '--force-if-includes', 9);
  if (!leased) return null;
  const leasedRefs = options.values
    .filter(([name]) => name.startsWith('--force-with'))
    .map(([, value]) => value.split(':')[0] ?? '');
  if ([...refspecs, ...leasedRefs].some(targetsMainBranch)) return FORCE_MAIN;
  const named = refspecs.slice(1);
  const everyBranch = hasLong(options, '--all', 3) || hasLong(options, '--branches', 3);
  return everyBranch || named.length === 0 || named.some(targetsCurrentBranch) ? LEASE_UNNAMED : null;
}

function deletesRemote(options: ParsedOptions, refspecs: readonly string[]): boolean {
  const deleting = isSet(options, 'd', '--delete', 4) || hasLong(options, '--mirror', 4);
  return deleting || refspecs.some((refspec) => refspec.startsWith(':'));
}

function judgePush(options: ParsedOptions): Verdict | null {
  const refspecs = allOperands(options);
  const forced = forces(options);
  if (forced || refspecs.some((refspec) => refspec.startsWith('+'))) return FORCE_PUSH;
  if (deletesRemote(options, refspecs)) return REMOTE_DELETE;
  return leasedPushVerdict(options, refspecs) ?? (refspecs.some(hasExpansion) ? UNCHECKED_GIT : null);
}

// `git send-pack` is the plumbing under push: `--force` or a `+` refspec force-pushes the same way.
function judgeSendPack({ long, operands }: ParsedOptions): Verdict | null {
  const forced = long.has('--force') || operands.some((refspec) => refspec.startsWith('+'));
  return forced ? FORCE_PUSH : null;
}

/** Denies a setting that turns husky off, and gives `unchecked` for one whose value an expansion decides. */
export function huskyVerdict(settings: readonly string[], unchecked: Verdict): Verdict | null {
  if (settings.includes('HUSKY=0')) return HUSKY_OFF;
  return settings.some((setting) => setting.startsWith('HUSKY=') && hasExpansion(setting)) ? unchecked : null;
}

function judgeCommit({ short }: ParsedOptions, command: Command, { options }: JudgeContext): Verdict | null {
  if (!options.blockNoVerify) return null;
  return short.has('n') ? NO_VERIFY : huskyVerdict(command.assignments, UNCHECKED_GIT);
}

// `git config <key> <value>`, `git config set <key> <value>` and `--add` set a key; a read names only a key.
function configSetting(operands: readonly string[]): ConfigEntry | null {
  const [first = '', second, third] = operands;
  if (first === 'set' && second !== undefined && third !== undefined) return { key: second, value: third };
  return second === undefined ? null : { key: first, value: second };
}

function judgeConfig({ operands }: ParsedOptions, _command: Command, context: JudgeContext): Verdict | null {
  const setting = configSetting(operands);
  return setting === null ? null : configVerdict([setting], 'config', context);
}

const judgeOutput: GitJudge = ({ long }) =>
  long.has('--output') || long.has('--no-index') ? OUTSIDE_REPO : null;
const judgeGrep: GitJudge = (options) =>
  isSet(options, 'O', '--open-files-in-pager', 4) ? RUNS_PAGER : null;

function discardsIf(discards: (...given: Parameters<GitJudge>) => boolean): GitJudge {
  return (...given) => (discards(...given) ? DISCARDS_WORK : null);
}

// `git clone -c core.fsmonitor=<program>` sets config in the new repository, which its checkout then uses.
function judgeClone(options: ParsedOptions, _command: Command, context: JudgeContext): Verdict | null {
  if (options.short.has('u')) return RUNS_ARGUMENT;
  const configs = valuesOf(options, ['-c', '--config']).map((value) => configEntry(value, false));
  return configVerdict(configs, 'clone', context);
}

const SUBCOMMANDS: ReadonlyMap<string, readonly [judge: GitJudge, values?: ValueOptions]> = new Map([
  ['push', [judgePush, PUSH_VALUES]],
  ['send-pack', [judgeSendPack, takes('', 'receive-pack exec')]],
  ['commit', [judgeCommit, COMMIT_VALUES]],
  ['reset', [discardsIf((options) => hasLong(options, '--hard', 4))]],
  ['clean', [discardsIf((options) => isSet(options, 'f', '--force', 3)), takes('e')]],
  ['checkout', [discardsIf(checkoutDiscards), takes('bB', 'orphan')]],
  ['restore', [discardsIf(restoreDiscards), takes('s', 'source')]],
  ['switch', [discardsIf(switchDiscards), takes('cC', 'create force-create orphan')]],
  ['branch', [discardsIf(branchDiscards), takes('u', 'set-upstream-to')]],
  ['stash', [discardsIf(({ operands: [action = ''] }) => ['drop', 'clear'].includes(action))]],
  ['diff', [judgeOutput]],
  ['log', [judgeOutput]],
  ['show', [judgeOutput]],
  ['grep', [judgeGrep, GREP_VALUES]],
  ['config', [judgeConfig, CONFIG_VALUES]],
  ['rm', [discardsIf(forces)]],
  ['worktree', [discardsIf((options) => options.operands[0] === 'remove' && forces(options))]],
  ['clone', [judgeClone, takes('obcju', 'origin branch config jobs')]],
]);

// `--upload-pack`, `--receive-pack` and `--exec` name the program git runs on the other side, which for a local
// or ssh remote is a program on this machine.
function runsArgument(options: ParsedOptions): boolean {
  return (
    hasLong(options, '--upload-pack', 5) ||
    hasLong(options, '--receive-pack', 6) ||
    options.long.has('--exec')
  );
}

/** Judges a git invocation: config and hook bypasses, destructive pushes, and commands that discard work or escape the repo. */
export function gitRule(command: Command, context: JudgeContext): Verdict | null {
  const { configs, execPath, subcommand, rest } = globalOptions(command.args);
  const fromConfig = configVerdict(configs, subcommand, context);
  if (fromConfig !== null) return fromConfig;
  const [judge, values] = SUBCOMMANDS.get(subcommand) ?? [];
  const options = parseOptions(rest, values);
  if (context.options.blockNoVerify && hasLong(options, '--no-verify', 6)) return NO_VERIFY;
  if (execPath || runsArgument(options)) return RUNS_ARGUMENT;
  return judge?.(options, command, context) ?? null;
}
