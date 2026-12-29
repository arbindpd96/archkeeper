import { takes, wordList } from './syntax.js';

/**
 * How a program that runs another command reads its arguments. `short`, `long` and `words` list the options
 * that take a value; `operands` counts the positionals before the command; `script` names the option whose value
 * is a shell command (`joinsRest` appends the remaining words to it); `evaluates` runs all remaining words as a
 * shell command; `subcommand` is the word that must follow for the program to act as a runner; `stdinProgram`
 * is what runs when the command is `-`; `replaces` reads xargs' replace string.
 */
export interface WrapperSpec {
  readonly short?: string;
  readonly long?: readonly string[];
  readonly words?: readonly string[];
  readonly operands?: number;
  readonly script?: readonly [letter: string, longName: string];
  readonly joinsRest?: boolean;
  readonly evaluates?: boolean;
  readonly subcommand?: string;
  readonly stdinProgram?: string;
  readonly replaces?: boolean;
}

const UV_RUN_VALUES = `
  --with --with-editable --with-requirements --python --project --directory --env-file --extra --group
  --only-group --no-group --package --index --default-index --index-url --extra-index-url --find-links
  --config-file --cache-dir --color --resolution --prerelease --exclude-newer --link-mode
  --index-strategy --keyring-provider --python-platform --allow-insecure-host --upgrade-package
  --reinstall-package --refresh-package --config-setting --config-settings-package --no-extra
  --exclude-newer-package --fork-strategy --no-binary-package --no-build-package --torch-backend
`;
// `uvx` (uv tool run) also takes `--from`, naming the package that provides the command.
const UVX_VALUES = `${UV_RUN_VALUES} --from`;

// `-c <command>` runs a shell command, and one operand comes before it.
const RUNS_SCRIPT: WrapperSpec = { script: ['c', '--command'], operands: 1 };

/** Programs that run another command, by name. */
export const WRAPPERS: ReadonlyMap<string, WrapperSpec> = new Map<string, WrapperSpec>([
  ...wordList('command builtin nohup setsid unbuffer noglob nocorrect busybox').map(
    (name): [string, WrapperSpec] => [name, {}],
  ),
  ['sudo', takes('ugCDhprtUTR', '--user --group --chdir --host --prompt --role')],
  ['doas', takes('uC')],
  ['su', { ...takes('sgGcw', '--shell --group --command'), ...RUNS_SCRIPT }],
  [
    'env',
    { ...takes('uCS', '--unset --chdir --split-string'), script: ['S', '--split-string'], joinsRest: true },
  ],
  ['exec', takes('a')],
  ['time', takes('of', '--output --format')],
  ['nice', takes('n', '--adjustment')],
  ['timeout', { ...takes('sk', '--signal --kill-after'), operands: 1 }],
  ['xargs', { ...takes('ILnPsEdaJRS', '--max-args --max-procs --delimiter --arg-file'), replaces: true }],
  ['stdbuf', takes('ioe', '--input --output --error')],
  ['caffeinate', takes('wt')],
  ['chroot', { long: ['--userspec', '--groups'], operands: 1 }],
  ['ionice', takes('cnpPu', '--class --classdata --pid --pgid --uid')],
  ['taskset', { operands: 1 }],
  ['nsenter', takes('tSG', '--target --setuid --setgid')],
  ['arch', { words: ['-arch', '-e'] }],
  ['flock', { ...takes('wEc', '--timeout --command'), ...RUNS_SCRIPT }],
  ['script', { ...takes('tc', '--timing --command'), ...RUNS_SCRIPT }],
  ['watch', { ...takes('nq', '--interval'), evaluates: true }],
  ['repeat', { operands: 1 }],
  ['uv', { ...takes('pfPC', UV_RUN_VALUES), subcommand: 'run', stdinProgram: 'python' }],
  ['uvx', takes('pfPC', UVX_VALUES)],
]);
