import { PACKAGE_JSON, scriptNames } from '../detect-node.js';
import { folderOf } from '../import-blocks.js';
import {
  type CheckContext,
  type Draft,
  filesWithin,
  isMemoryFile,
  withFoldersAbove,
} from './check-context.js';
import { shown } from './fix-text.js';
import { MAX_HOPS } from './load-graph.js';
import { memo } from './memo.js';
import { pathFinding, PLACEHOLDER, PLANNED, type Wording } from './named-path.js';
import type { Piece } from './pieces.js';

/** One command of a memory file: its words, without a prompt or variables set before it. */
interface Command {
  readonly file: string;
  readonly line: number;
  readonly words: readonly string[];
}

/** A command that runs a package script, with the folder of the package.json nearest its file. */
interface ScriptRun {
  readonly file: string;
  readonly name: string;
  readonly folder: string;
  /** The command up to the script's name, as a finding prints it. */
  readonly written: string;
  readonly program: string;
}

type Finding = Omit<Draft, 'file' | 'line'>;

const NOT_SHELL =
  /^(?:json[c5]?|ya?ml|toml|[cm]?[jt]sx?|javascript|typescript|diff|python|py|md|markdown)\b/i;
const SETUP = /^(?:[$>]\s+)?(?:\w+=\S*\s+)*/;
const PACKAGE_RUN = /^(?:npm (?:run|run-script)|pnpm run) |^npm (?=(?:test|start)(?: |$))/;
const ELSEWHERE = /^(?:-C|--prefix|--dir|-w|--workspaces?|--filter|-F|-r|--recursive|--if-present)(?:=|$)/;
const RUNNER = /^(?:bash|sh|zsh|node|python3?|tsx|npx tsx|uv run(?: python3?)?) /;
const EXPLICIT = /^(?![-/~])[^\\:]+$/;
const SCRIPT = /\.(?:[cm]?[jt]s|[jt]sx|py|sh|bash|zsh)$/;
const NO_EXTENSION = /(?:^|\/)[^/.]+$/;
/** The least share of letter pairs that two script names have in common when one may be meant for the other. */
const CLOSE = 0.5;
const GONE: Wording = {
  id: 'MEM-17',
  gone: 'does not exist',
  why: 'Claude is told to run a script that is gone, so it fails or improvises a replacement.',
};

// In plain text only a line that is a command and its flags is one: "npm test runs all" is a sentence.
function isBare({ words }: Command): boolean {
  const line = words.join(' ');
  const program = (RUNNER.exec(line) ?? PACKAGE_RUN.exec(line))?.[0] ?? '';
  const [, ...rest] = line.slice(program.length).split(' ');
  return rest.every((word) => word.startsWith('-'));
}

// What follows a cd, in the rest of its line or code block, runs in a folder doctor does not work out.
function commandsIn(file: string, { kind, text, line, lang }: Piece, lines: readonly string[]): Command[] {
  if (kind === 'link' || NOT_SHELL.test(lang)) return [];
  const commands = text.split('\n').flatMap((own, index) =>
    own
      .replace(/(?:^|\s)#.*/, '')
      .split(/&&|\|\||[;|]/)
      .map((part): Command => {
        return { file, line: line + index, words: part.trim().replace(SETUP, '').split(/\s+/) };
      }),
  );
  const away = commands.findIndex(({ words }) => words[0] === 'cd' || words[0] === 'pushd');
  return (away === -1 ? commands : commands.slice(0, away)).filter(
    (one) => !PLANNED.test(lines[one.line - 1] ?? '') && (kind !== 'prose' || isBare(one)),
  );
}

function scriptRun(context: CheckContext, { file, words }: Command): ScriptRun | undefined {
  const line = words.join(' ');
  const run = PACKAGE_RUN.exec(line)?.[0];
  if (run === undefined) return undefined;
  const [own = ''] = line.slice(run.length).split(/(?:^| )-- /);
  const rest = own.split(' ');
  const name = rest.find((word) => word !== '' && !word.startsWith('-'));
  // `npm run env` is npm's own, and lists the environment.
  if (name === undefined || name === 'env' || PLACEHOLDER.test(name)) return undefined;
  const folder = withFoldersAbove(folderOf(file)).find((one) => context.manifest(one) !== 'absent');
  if (folder === undefined || rest.some((word) => ELSEWHERE.test(word))) return undefined;
  return { file, name, folder, written: shown(run + name), program: words[0] ?? '' };
}

function pairs(text: string): Set<string> {
  return new Set(Array.from({ length: text.length - 1 }, (_, index) => text.slice(index, index + 2)));
}

function closest(name: string, scripts: ReadonlySet<string>): string | undefined {
  const own = pairs(name);
  const score = (script: string): number => {
    const other = pairs(script);
    return (2 * [...own].filter((pair) => other.has(pair)).length) / (own.size + other.size || 1);
  };
  const [best] = [...scripts]
    .map((script) => ({ script, score: score(script) }))
    .sort((left, right) => right.score - left.score);
  return best !== undefined && best.score >= CLOSE ? best.script : undefined;
}

function pathFrom(folder: string, name: string): string {
  return folder === '' ? name : `${folder}/${name}`;
}

function scriptsOf(context: CheckContext, folder: string): ReadonlySet<string> | undefined {
  const manifest = context.manifest(folder);
  return typeof manifest === 'object' ? scriptNames(manifest.scripts) : undefined;
}

function missingScript(
  context: CheckContext,
  { file, name, folder, written, program }: ScriptRun,
  scripts: ReadonlySet<string>,
): Finding {
  const manifest = shown(pathFrom(folder, PACKAGE_JSON));
  const others = context.filesNamed(PACKAGE_JSON).map(folderOf);
  const holder = others.find((one) => one !== folder && scriptsOf(context, one)?.has(name));
  const { capped, unread } = context.view.walk();
  const isUnsure = capped || unread.length > 0 || others.some((one) => scriptsOf(context, one) === undefined);
  const mayBeElsewhere = holder !== undefined || isUnsure || (folder === '' && context.isWorkspace());
  const near = closest(name, scripts);
  const add = `add a ${shown(name)} script to ${manifest}.`;
  const change = near === undefined ? add : `change it to \`${program} run ${shown(near)}\`, or ${add}`;
  return {
    id: 'MEM-16',
    severity: mayBeElsewhere || !isMemoryFile(context, file) ? 'info' : 'warn',
    problem: `\`${written}\` names a script that ${manifest} does not have.`,
    why: `when Claude runs it, ${program} stops with a missing-script error, and the step is skipped or improvised.`,
    fix:
      holder === undefined
        ? change
        : `if it means the script in ${shown(pathFrom(holder, PACKAGE_JSON))}, name that folder on the line.`,
  };
}

function scriptFinding(context: CheckContext, command: Command): Finding | undefined {
  const run = scriptRun(context, command);
  if (run === undefined) return undefined;
  const scripts = scriptsOf(context, run.folder);
  if (scripts === undefined) {
    const manifest = shown(pathFrom(run.folder, PACKAGE_JSON));
    return {
      id: 'MEM-19',
      severity: 'info',
      problem: `doctor could not check \`${run.written}\`: ${manifest} cannot be read.`,
      why: 'the script it names may not exist.',
      fix: `fix the JSON of ${manifest}, or check its size and permissions.`,
    };
  }
  // npm start runs server.js where there is no start script.
  const isServer =
    run.name === 'start' && context.view.real(pathFrom(run.folder, 'server.js')).kind !== 'missing';
  return scripts.has(run.name) || isServer ? undefined : missingScript(context, run, scripts);
}

/** The script file a command runs by an explicit path, as in `./run.sh` or `node scripts/a.mjs`. */
function runPath({ words }: Command): string | undefined {
  const line = words.join(' ');
  const [path = ''] = line.replace(RUNNER, '').split(' ');
  if (!EXPLICIT.test(path) || PLACEHOLDER.test(path)) return undefined;
  const isRun = RUNNER.test(line)
    ? path.includes('/') || SCRIPT.test(path)
    : path.startsWith('./') && (SCRIPT.test(path) || NO_EXTENSION.test(path));
  return isRun ? path : undefined;
}

/** MEM-16 and MEM-17: a package script or a script file that a memory file tells Claude to run and that is not there. */
export function commandFindings(context: CheckContext): Draft[] {
  return filesWithin(context, MAX_HOPS).flatMap(({ path: file }) => {
    const lines = context.graph.file(file).lfText.split('\n');
    const commands = context.pieces(file).flatMap((piece) => commandsIn(file, piece, lines));
    const findingOf = memo((text): Finding | undefined => {
      const command = { file, line: 1, words: text.split(' ') };
      const path = runPath(command);
      return path === undefined
        ? scriptFinding(context, command)
        : pathFinding(context, { file, path }, GONE);
    });
    return commands.flatMap(({ line, words }): Draft[] => {
      const finding = findingOf(words.join(' '));
      return finding === undefined ? [] : [{ ...finding, file, line }];
    });
  });
}
