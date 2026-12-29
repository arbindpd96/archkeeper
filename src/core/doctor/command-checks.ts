import { PACKAGE_JSON } from '../detect-node.js';
import { folderOf } from '../import-blocks.js';
import type { Span } from '../token-places.js';
import {
  type CheckContext,
  type Draft,
  filesWithin,
  isMemoryFile,
  lastName,
  withFoldersAbove,
} from './check-context.js';
import { type Exemption, exemptIn } from './exempt.js';
import { shown } from './fix-text.js';
import { MAX_HOPS } from './load-graph.js';
import { memo } from './memo.js';
import { pathFinding, PLACEHOLDER, type Wording } from './named-path.js';
import { packageScripts, type PackageScripts, type Scripts } from './package-scripts.js';
import type { Piece } from './pieces.js';

/** One command of a memory file: its words, without a prompt or variables set before it. */
export interface Command {
  readonly file: string;
  readonly line: number;
  readonly words: readonly string[];
  readonly exemption?: Exemption;
  /** Where the code span that holds it stands, for one in a sentence. */
  readonly place?: Span | undefined;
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
type Context = CheckContext & PackageScripts;

/** The languages of a code block that holds commands; one without a language may. */
const SHELL =
  /^(?:|(?:sh|bash|zsh|fish|shell|console|terminal|shell-?session|powershell|pwsh|ps1|cmd|bat)(?:[\s{,].*)?)$/i;
const SETUP = /^(?:[$>]\s+)?(?:\w+=\S*\s+)*/;
const PACKAGE_RUN = /^(?:npm (?:run|run-script)|pnpm run) |^npm (?=(?:test|start)(?: |$))/;
const ELSEWHERE = /^(?:-C|--prefix|--dir|-w|--workspaces?|--filter|-F|-r|--recursive|--if-present)(?:=|$)/;
const RUNNER = /^(?:bash|sh|zsh|node|python3?|tsx|npx tsx|uv run(?: python3?)?) /;
const EXPLICIT = /^(?![-/~])[^\\:]+$/;
const SCRIPT = /\.(?:[cm]?[jt]s|[jt]sx|py|sh|bash|zsh)$/;
const NO_EXTENSION = /(?:^|\/)[^/.]+$/;
const GONE: Wording = {
  id: 'MEM-17',
  gone: 'does not exist',
  why: 'Claude is told to run a script that is gone, so it fails or improvises a replacement.',
  isFile: true,
};

// In plain text only a line that is a command and its flags is one: "npm test runs all" is a sentence.
function isBare({ words }: Command): boolean {
  const line = words.join(' ');
  const program = (RUNNER.exec(line) ?? PACKAGE_RUN.exec(line))?.[0] ?? '';
  const [, ...rest] = line.slice(program.length).split(' ');
  return rest.every((word) => word.startsWith('-'));
}

// What follows a cd, in the rest of its line or code block, runs in a folder doctor does not work out.
function commandsIn(file: string, piece: Piece, isExempt: ReturnType<typeof exemptIn>): Command[] {
  const { kind, text, line, lang } = piece;
  if (kind === 'link' || !SHELL.test(lang)) return [];
  const place = kind === 'span' ? piece.place : undefined;
  const commands = text.split('\n').flatMap((own, index) =>
    own
      .replace(/(?:^|\s)#.*/, '')
      .split(/&&|\|\||[;|]/)
      .map((part): Command => {
        return { file, line: line + index, words: part.trim().replace(SETUP, '').split(/\s+/) };
      }),
  );
  const away = commands.findIndex(({ words }) => words[0] === 'cd' || words[0] === 'pushd');
  return (away === -1 ? commands : commands.slice(0, away))
    .filter((one) => kind !== 'prose' || isBare(one))
    .map((one) => ({ ...one, place, exemption: isExempt(one.line, place) }))
    .filter(({ exemption }) => exemption !== 'silent');
}

/** The commands a memory file holds, without those its own words say not to run. */
export function commandsOf(context: CheckContext, file: string): Command[] {
  const isExempt = exemptIn(context.graph.file(file).lfText);
  return context.pieces(file).flatMap((piece) => commandsIn(file, piece, isExempt));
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

function pathIn(folder: string, name: string): string {
  return folder === '' ? name : `${folder}/${name}`;
}

function missingScript(
  context: Context,
  { file, name, folder, written, program }: ScriptRun,
  { closest }: Scripts,
): Finding {
  const manifest = shown(pathIn(folder, PACKAGE_JSON));
  const holder = context.holderOf(name, folder);
  const mayBeElsewhere =
    holder !== undefined || context.isUnsure() || (folder === '' && context.isWorkspace());
  const near = closest(name);
  const add = `add ${shown(name) === name ? `a ${name}` : 'that'} script to ${manifest}.`;
  const change = near === undefined ? add : `change it to \`${program} run ${shown(near)}\`, or ${add}`;
  return {
    id: 'MEM-16',
    severity: mayBeElsewhere || !isMemoryFile(context, file) ? 'info' : 'warn',
    problem: `\`${written}\` names a script that ${manifest} does not have.`,
    why: 'Claude is told to run a script that is gone, so it fails or improvises a replacement.',
    fix:
      holder === undefined
        ? change
        : `if it means the script in ${shown(pathIn(holder, PACKAGE_JSON))}, name that folder on the line.`,
  };
}

function scriptFinding(context: Context, command: Command): Finding | undefined {
  const run = scriptRun(context, command);
  if (run === undefined) return undefined;
  const scripts = context.scriptsIn(run.folder);
  if (scripts === undefined) {
    const manifest = shown(pathIn(run.folder, PACKAGE_JSON));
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
    run.name === 'start' && context.view.real(pathIn(run.folder, 'server.js')).kind !== 'missing';
  return scripts.names.has(run.name) || isServer ? undefined : missingScript(context, run, scripts);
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
export function commandFindings(checks: CheckContext): Draft[] {
  const context = { ...checks, ...packageScripts(checks) };
  return filesWithin(context, MAX_HOPS).flatMap(({ path: file }) => {
    const commands = commandsOf(context, file);
    // What a compiler is told to write with -o is there only once it has run.
    const built = new Set(
      commands.flatMap(({ words }) =>
        words.filter((_word, index) => words[index - 1] === '-o').map((word) => lastName(word)),
      ),
    );
    const findingOf = memo((text): Finding | undefined => {
      const command = { file, line: 1, words: text.split(' ') };
      const path = runPath(command);
      if (path === undefined) return scriptFinding(context, command);
      return built.has(lastName(path)) ? undefined : pathFinding(context, { file, path }, GONE);
    });
    return commands.flatMap(({ line, words, exemption }): Draft[] => {
      const finding = findingOf(words.join(' '));
      if (finding === undefined) return [];
      return [{ ...finding, severity: exemption === 'note' ? 'info' : finding.severity, file, line }];
    });
  });
}
