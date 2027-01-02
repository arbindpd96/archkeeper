import { takes, wordList } from './syntax.js';

/** How a program that runs another command reads its arguments. */
export interface WrapperSpec {
  /** The letters of the options that take a value. */
  readonly short?: string;
  /** The long options that take a value. */
  readonly long?: readonly string[];
  /** Options of one dash and a whole word that take a value, such as `-arch`. */
  readonly words?: readonly string[];
  /** How many operands stand before the command. */
  readonly operands?: number;
  /** The option whose value is a shell command. */
  readonly script?: readonly [letter: string, longName: string];
  /** Whether the remaining words are appended to that shell command. */
  readonly joinsRest?: boolean;
  /** Whether all remaining words run as one shell command. */
  readonly evaluates?: boolean;
  /** The word that must follow for the program to run a command at all, such as `uv run`. */
  readonly subcommand?: string;
  /** What runs when the command is `-`. */
  readonly stdinProgram?: string;
  /** Whether it has a replace string, as xargs does. */
  readonly replaces?: boolean;
}

const UV_RUN_VALUES = `
  with with-editable with-requirements python project directory env-file extra group only-group no-group
  package index default-index index-url extra-index-url find-links config-file cache-dir color resolution
  prerelease exclude-newer link-mode index-strategy keyring-provider python-platform allow-insecure-host
  upgrade-package reinstall-package refresh-package config-setting config-settings-package no-extra
  exclude-newer-package fork-strategy no-binary-package no-build-package torch-backend
`;

// `-c <command>` runs a shell command, and one operand comes before it.
const RUNS_SCRIPT: WrapperSpec = { script: ['c', '--command'], operands: 1 };

/** System programs and shell words that run another command, by name. */
export const WRAPPERS: ReadonlyMap<string, WrapperSpec> = new Map<string, WrapperSpec>([
  ...wordList('command builtin nohup setsid unbuffer noglob nocorrect busybox').map(
    (name): [string, WrapperSpec] => [name, {}],
  ),
  ['sudo', takes('ugCDhprtUTR', 'user group chdir host prompt role')],
  ['doas', takes('uC')],
  ['su', { ...takes('sgGcw', 'shell group command'), ...RUNS_SCRIPT }],
  ['env', { ...takes('uCS', 'unset chdir split-string'), script: ['S', '--split-string'], joinsRest: true }],
  ['exec', takes('a')],
  ['time', takes('of', 'output format')],
  ['nice', takes('n', 'adjustment')],
  ['timeout', { ...takes('sk', 'signal kill-after'), operands: 1 }],
  ['xargs', { ...takes('ILnPsEdaJRS', 'max-args max-procs delimiter arg-file'), replaces: true }],
  ['stdbuf', takes('ioe', 'input output error')],
  ['caffeinate', takes('wt')],
  ['chroot', { ...takes('', 'userspec groups'), operands: 1 }],
  ['ionice', takes('cnpPu', 'class classdata pid pgid uid')],
  ['taskset', { operands: 1 }],
  ['nsenter', takes('tSG', 'target setuid setgid')],
  ['arch', { words: ['-arch', '-e'] }],
  ['flock', { ...takes('wEc', 'timeout command'), ...RUNS_SCRIPT }],
  ['script', { ...takes('tc', 'timing command'), ...RUNS_SCRIPT }],
  ['watch', { ...takes('nq', 'interval'), evaluates: true }],
  ['repeat', { operands: 1 }],
  ['uv', { ...takes('pfPC', UV_RUN_VALUES), subcommand: 'run', stdinProgram: 'python' }],
  // `uvx` (uv tool run) also takes `--from`, naming the package that provides the command.
  ['uvx', takes('pfPC', `${UV_RUN_VALUES} from`)],
]);

/** The wrappers, the runners from npm and wsl, which a rule or a project's own list may also name. */
export const ALL_WRAPPERS: ReadonlyMap<string, WrapperSpec> = new Map<string, WrapperSpec>([
  ...WRAPPERS,
  ['cross-env', {}],
  ['cross-env-shell', { evaluates: true }],
  ['dotenv', takes('evpc')],
  ['dotenv-cli', takes('evpc')],
  ['env-cmd', takes('efr', 'environments file rc-file')],
  ['npx', { ...takes('pcw', 'package call workspace'), script: ['c', '--call'] }],
  ['wsl', takes('du', 'distribution user cd')],
]);
