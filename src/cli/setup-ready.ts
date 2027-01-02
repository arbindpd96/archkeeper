import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { CODE_INTELLIGENCE, pluginInstallLine } from '../core/code-intelligence.js';
import { npxLine } from '../core/command-words.js';
import type { ComposeTool } from '../core/compose-schema.js';
import { lockFilePath } from '../core/lock.js';
import { MCP_FILE, SETTINGS_FILE } from '../core/manifest-schema.js';
import type { ApplyResult } from './apply.js';
import type { GitState } from './git-state.js';
import { toolsLeft } from './init-compose.js';
import { guidedSteps } from './init-guided.js';
import { startCommand } from './init-report.js';
import type { InitRun } from './init-run.js';
import { nextSteps, type Step } from './look/blocks.js';
import { beside, type Content, fold, toned } from './look/lines.js';
import { building } from './look/motion.js';
import { type Theme, within } from './look/theme.js';
import { numberedSteps } from './plan-lines.js';
import type { Planned } from './run.js';
import { writingGate } from './setup-screens.js';

const POINT = 2;
const BUILD_FIRST = 'Build your first feature: type in Claude Code';
const LANGUAGES = ['Python', 'TypeScript and JavaScript'];

/** A file of the user's with the kit's version beside it. */
interface WaitingFile {
  readonly file: string;
  /** Whether setup changed other lines of it. */
  readonly isChanged: boolean;
}

/** What is left to do and to know once setup has written its files. */
export interface Ready {
  readonly steps: readonly Step[];
  readonly waiting: readonly WaitingFile[];
  /** JSON files that could take no lines, which have a remedy of their own. */
  readonly waitingJson: readonly string[];
  /** Steps that come only with a reason, such as a linter's missing packages. */
  readonly more: readonly string[];
  /** Tools by others that the config composes with and nobody has added yet. */
  readonly tools: readonly ComposeTool[];
  /** Where the files are as they were before, when setup changed any. */
  readonly backup: string | undefined;
  /** Whether to say where the extras are, which comes once, with the first setup of a project. */
  readonly namesExtras: boolean;
}

/** One point of a list, each of its texts from a line of its own. */
function point(theme: Theme, ...texts: readonly Content[]): string[] {
  const room = within(theme, theme.width - POINT);
  return beside(
    theme.signs.note,
    POINT,
    texts.flatMap((text) => fold(room, text)),
  );
}

function waitingLines(theme: Theme, { waiting, waitingJson }: Ready, { sidecarSuffix }: Brand): string[][] {
  const block = (...texts: readonly Content[]): string[] => texts.flatMap((text) => fold(theme, text));
  const ours = `Ours is next to it and ends in ${sidecarSuffix}.`;
  const update = toned('command', npxLine('update'));
  return [
    ...waiting.map(({ file, isChanged }) =>
      block(toned('look', file), `${isChanged ? '' : 'Yours is unchanged. '}${ours}`),
    ),
    waiting.length === 0 ? [] : block('Take what you want from ours, delete it, then run:', update),
    ...waitingJson.map((file) =>
      block(
        toned('look', file),
        `We could not add our lines: it is a link, a folder or not plain text. ${ours}`,
      ),
    ),
    waitingJson.length === 0
      ? []
      : block(
          'You can keep both. To let us add them, make yours a plain file, delete ours, then run:',
          update,
        ),
  ];
}

function toolLines(theme: Theme, { name, commands, warning }: ComposeTool): string[] {
  const typed = commands.map((command) => toned('command', command));
  return point(theme, `Add ${name}:`, ...typed, ...(warning === undefined ? [] : [warning]));
}

/** Everything below the finished gate; the extras come last, in a quiet sentence, so that the steps stay in sight. */
export function readyBlocks(theme: Theme, ready: Ready, brand: Brand): string[][] {
  const { steps, more, tools, backup, namesExtras } = ready;
  return [
    nextSteps(theme, steps),
    ...waitingLines(theme, ready, brand),
    more.flatMap((text) => point(theme, text)),
    ...tools.map((tool) => toolLines(theme, tool)),
    backup === undefined ? [] : fold(theme, ['The files as they were: ', toned('strong', backup)]),
    namesExtras ? fold(theme, toned('quiet', `Extras for later are in ${npxLine('setup')} --help.`)) : [],
  ];
}

/** What `setup --help` says about the extras, which setup's last screen only points to. */
export function extrasHelp(): string {
  const plugins = CODE_INTELLIGENCE.filter(({ language }) => LANGUAGES.includes(language));
  return [
    '',
    'Extras for later, to type in Claude Code:',
    '  /sandbox',
    '      limits what commands can reach; not on Windows',
    ...plugins.flatMap((plugin) => [
      `  ${pluginInstallLine(plugin)}`,
      `      jumps to definitions in ${plugin.language}; needs ${plugin.binary} on this computer`,
    ]),
  ].join('\n');
}

// What a commit may take up depends on what was there before: `git add -A` would also take what nobody has looked at.
function gitSteps(before: GitState, after: GitState, { displayName }: Brand): Step[] {
  if (before === 'not-a-repo') {
    return [{ label: 'Start to use git, so that you can undo things', command: 'git init' }];
  }
  if (before === 'dirty') return [{ label: 'Look at the changes, then commit them', command: 'git status' }];
  if (before !== 'clean' || after !== 'dirty') return [];
  return [{ label: 'Commit', command: `git add -A && git commit -m "Add ${displayName}"` }];
}

/** What a run that wrote something knows when it ends. */
export interface Ended {
  readonly before: GitState;
  readonly sidecars: readonly string[];
  readonly more: readonly string[];
  readonly backup: string | undefined;
}

function readyOf(run: InitRun, planned: Planned, { before, sidecars, ...rest }: Ended): Ready {
  const { brand, rootReal, session } = run;
  const files = sidecars.map((sidecar) => sidecar.slice(0, -brand.sidecarSuffix.length));
  const isJson = (file: string): boolean => file === SETTINGS_FILE || file === MCP_FILE;
  const command = startCommand([...planned.tree.keys()]);
  return {
    ...rest,
    steps: [
      ...gitSteps(before, session.context.gitState(rootReal), brand),
      { label: 'Start Claude Code, or start it again if it is open', command: 'claude' },
      ...(command === undefined ? [] : [{ label: BUILD_FIRST, command }]),
    ],
    waiting: files
      .filter((file) => !isJson(file))
      .map((file) => ({ file, isChanged: planned.plan.writes.has(file) })),
    waitingJson: files.filter(isJson),
    tools: toolsLeft(planned, session.catalog.compose),
    namesExtras: planned.existing === undefined,
  };
}

/** Tells a person what to do next; a newcomer's `--guided` run ends with its own three plain steps instead. */
export function showReady(run: InitRun, planned: Planned, ended: Ended): void {
  const { theme, show } = run.asking.report;
  const ready = readyOf(run, planned, ended);
  const guided = guidedSteps(run, planned);
  const own = guided === undefined ? {} : { steps: [], namesExtras: false };
  show(
    ...readyBlocks(theme, { ...ready, ...own }, run.brand),
    numberedSteps(guided ?? []).map((line) => line.trim()),
  );
}

/** Applies the plan while the arch is built, one picture for each file, and leaves the finished gate. */
export async function writeInPerson(
  run: InitRun,
  planned: Planned,
  waiting: number,
  apply: (onWrite: (file: string) => void) => ApplyResult,
): Promise<ApplyResult> {
  const { asking, brand, session } = run;
  const { terminal, output } = session.context;
  const { theme } = asking.report;
  const isOurs = (file: string): boolean => file.startsWith(`${brand.stateDir}/`);
  const files = planned.written.filter((file) => !isOurs(file));
  const replaced = files.filter((file) => typeof planned.plan.expected.get(file) === 'string').length;
  const written = { folder: path.basename(run.root), files: files.length, replaced, waiting };
  const stage = { theme, rows: terminal.rows, write: output.stdout, keyboard: process.stdin };
  return building(
    stage,
    files.length,
    (scene) => writingGate(theme, scene, written, brand),
    (report) => {
      let done = 0;
      return apply((file) => {
        if (file === lockFilePath(brand)) report(files.length, 'the record of every file');
        else if (!isOurs(file)) report(done++, file);
      });
    },
  );
}
