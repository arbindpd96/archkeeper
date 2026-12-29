import { LOCKS } from 'package-manager-detector/constants';
import { nodeSignals, PACKAGE_JSON } from '../../detect-node.js';
import { folderOf } from '../../import-blocks.js';
import {
  type CheckContext,
  type Draft,
  filesWithin,
  isMemoryFile,
  withFoldersAbove,
} from '../check-context.js';
import { type Command, commandsOf } from '../command-checks.js';
import { followsNot } from '../exempt.js';
import { named, shown } from '../fix-text.js';
import { isPrivatePath } from '../import-target.js';
import { MAX_HOPS } from '../load-graph.js';
import { memo, once } from '../memo.js';
import { TASK_FILES, taskNames, type TaskProgram } from './task-files.js';

/** A Makefile or justfile with what it defines: `unknown` where that takes running it, `unread` without its text. */
interface TaskFile {
  readonly path: string;
  readonly names: ReadonlySet<string> | 'unknown' | 'unread';
}

type FindTasks = (program: TaskProgram, folder: string) => TaskFile | undefined;
type Finding = Pick<Draft, 'id' | 'severity' | 'problem' | 'why' | 'fix'>;

const TARGET = /^[A-Za-z_][\w-]*$/;
/** English after `make` or `just` in a text that is in a code block but is no command. */
const PROSE = new Set(
  'sure it the a an use run this that them one and works work like for to in so as is does because with when your'.split(
    ' ',
  ),
);
const INSTALL = /^(npm|pnpm|yarn|bun) (?:install|ci|i)(?= |$)/;
const MANAGERS = /\b(?:npm|pnpm|yarn|bun)\b/g;
/** A sentence about what an install does, as in "`npm install` breaks the workspace", which may tell no one to run it. */
const DESCRIBED = /(?:install|ci|i)`[ \t]{1,8}(?:breaks?|fails?|is|does|would|will|can|may)\b/;
/** Flags that name another folder or file, or that install for the whole machine. */
const ELSEWHERE =
  /^(?:-[Cf]|(?:-g|--(?:prefix|dir|cwd|global|directory|file|makefile|justfile|working-directory))(?:=|$))/;

function pathIn(folder: string, name: string): string {
  return folder === '' ? name : `${folder}/${name}`;
}

function severityOf(context: CheckContext, { file, exemption }: Command): Draft['severity'] {
  return exemption === 'note' || !isMemoryFile(context, file) ? 'info' : 'warn';
}

function taskFinder({ view }: CheckContext): FindTasks {
  const finderOf = (program: TaskProgram): ((folder: string) => TaskFile | undefined) =>
    memo((folder) => {
      const path = TASK_FILES[program]
        .map((name) => pathIn(folder, name))
        .find((one) => view.real(one).kind !== 'missing');
      if (path === undefined) return undefined;
      const real = view.real(path);
      const text = 'path' in real && !isPrivatePath(real.path) ? view.read(path) : undefined;
      return { path, names: text === undefined ? 'unread' : (taskNames(program, text) ?? 'unknown') };
    });
  const finders = { make: finderOf('make'), just: finderOf('just') };
  return (program, folder) =>
    withFoldersAbove(folder)
      .map(finders[program])
      .find((found) => found !== undefined);
}

/** The one target a command names, or undefined for none, several, a variable, or words that are no command. */
function targetOf([program, ...rest]: readonly string[]): readonly [TaskProgram, string] | undefined {
  if (program !== 'make' && program !== 'just') return undefined;
  const [target, more] = rest.filter((word) => !word.startsWith('-') && !word.includes('='));
  if (target === undefined || more !== undefined || !TARGET.test(target)) return undefined;
  return PROSE.has(target) || rest.some((word) => ELSEWHERE.test(word)) ? undefined : [program, target];
}

function uncheckedTarget(command: string, file: string): Finding {
  return {
    id: 'MEM-19',
    severity: 'info',
    problem: `doctor could not check \`${command}\`: it cannot read ${file}, or never reads what that links to.`,
    why: 'the target may be gone, and Claude would then fail or improvise a replacement.',
    fix: `nothing is required; make ${file} a readable file of at most 4 MiB if you want doctor to check it.`,
  };
}

function missingTarget(
  context: CheckContext,
  tasks: TaskFile | undefined,
  [program, target]: readonly [TaskProgram, string],
): Finding | undefined {
  if (tasks === undefined || tasks.names === 'unknown') return undefined;
  if (tasks.names === 'unread') return uncheckedTarget(`${program} ${shown(target)}`, shown(tasks.path));
  if (tasks.names.has(target)) return undefined;
  // make is content with a file or a folder of that name, and builds `hello` from `hello.c` by a rule of its own.
  const folder = folderOf(tasks.path);
  if (context.view.real(pathIn(folder, target)).kind !== 'missing') return undefined;
  if (program === 'make' && context.shortNames(folder).has(target)) return undefined;
  const others = TASK_FILES[program].flatMap((name) => context.filesNamed(name));
  const has = tasks.names.size === 0 ? 'nothing' : named([...tasks.names]);
  return {
    id: 'MEM-28',
    severity: others.some((path) => path !== tasks.path) ? 'info' : 'warn',
    problem: `\`${program} ${shown(target)}\` names a target that ${shown(tasks.path)} does not have.`,
    why: 'Claude is told to run a target that is gone, so it fails or improvises a replacement.',
    fix: `correct the name, or add the target; the file has ${has}.`,
  };
}

function targetFindings(context: CheckContext, find: FindTasks, commands: readonly Command[]): Draft[] {
  const [first] = commands;
  if (first === undefined) return [];
  const folder = folderOf(first.file);
  const findingOf = memo((text) => {
    const named = targetOf(text.split(' '));
    return named && missingTarget(context, find(named[0], folder), named);
  });
  return commands.flatMap((command): Draft[] => {
    const finding = findingOf(command.words.join(' '));
    if (finding === undefined) return [];
    const { file, line } = command;
    const severity = finding.severity === 'info' ? 'info' : severityOf(context, command);
    return [{ ...finding, severity, file, line }];
  });
}

/** The package manager a project surely uses: the only one its lockfiles name, with no other in package.json. */
function managerOf({ view, manifest }: CheckContext): string | undefined {
  if (typeof manifest('') !== 'object') return undefined;
  const names = view.list('');
  const locked = new Set<string>(
    names.flatMap((name) => (Object.hasOwn(LOCKS, name) ? (LOCKS[name] ?? []) : [])),
  );
  const detected = nodeSignals(view, names)?.packageManager;
  // Without a lockfile npm is only what detection falls back to.
  if (locked.size === 0) return detected === 'npm' ? undefined : detected;
  return locked.size === 1 && detected !== undefined && locked.has(detected) ? detected : undefined;
}

function installerOf({ words }: Command): string | undefined {
  const match = INSTALL.exec(words.join(' '));
  const rest = words.slice(2);
  const isPlain = rest.every((word) => word.startsWith('-') && !ELSEWHERE.test(word));
  return isPlain ? match?.[1] : undefined;
}

/** The manager's command for an install, as strict about the lockfile as the one it replaces. */
function installWith(manager: string, { words }: Command): string {
  const isFrozen = words.some((word) => /^(?:ci|--frozen-lockfile|--immutable)$/.test(word));
  if (!isFrozen) return `\`${manager} install\``;
  if (manager === 'npm') return '`npm ci`';
  const frozen = `\`${manager} install --frozen-lockfile\``;
  return manager === 'yarn' ? `${frozen}, or from Yarn 2 on to \`yarn install --immutable\`` : frozen;
}

function installFindings(context: CheckContext, commands: readonly Command[], manager: string): Draft[] {
  const installs = commands.flatMap((command) => {
    const installer = installerOf(command);
    return installer === undefined ? [] : [{ command, installer }];
  });
  // A guide that gives the command for each manager gives the right one too.
  if (installs.some(({ installer }) => installer === manager)) return [];
  const { lfText } = context.graph.file(commands[0]?.file ?? '');
  const lines = lfText.split('\n');
  const namesTwo = memo((line) => new Set(lines[Number(line) - 1]?.match(MANAGERS)).size > 1);
  const isDescribed = memo((line) => DESCRIBED.test(lines[Number(line) - 1] ?? ''));
  return installs.flatMap(({ command, installer }): Draft[] => {
    const { file, line } = command;
    const nearest = withFoldersAbove(folderOf(file)).find((one) => context.manifest(one) !== 'absent');
    if (nearest !== '' || namesTwo(String(line))) return [];
    // The fix would turn "do not use `npm install`" against the right command.
    if (command.place !== undefined && followsNot(lfText, command.place)) return [];
    return [
      {
        id: 'MEM-29',
        severity: isDescribed(String(line)) ? 'info' : severityOf(context, command),
        file,
        line,
        problem: `this installs with ${installer}, and the project uses ${manager}.`,
        why: `Claude would write a second lockfile, and may get other versions than ${manager} would.`,
        fix: `change it to ${installWith(manager, command)}.`,
      },
    ];
  });
}

/** MEM-28, a make or just target that is not there, and MEM-29, an install with another package manager. */
export function commandAudit(context: CheckContext): Draft[] {
  const find = taskFinder(context);
  const manager = once(() => (context.view.list('').includes(PACKAGE_JSON) ? managerOf(context) : undefined));
  return filesWithin(context, MAX_HOPS).flatMap(({ path }) => {
    const commands = commandsOf(context, path);
    const own = commands.some((command) => installerOf(command) !== undefined) ? manager() : undefined;
    return [
      ...targetFindings(context, find, commands),
      ...(own === undefined ? [] : installFindings(context, commands, own)),
    ];
  });
}
