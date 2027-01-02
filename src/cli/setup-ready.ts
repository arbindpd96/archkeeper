import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { CODE_INTELLIGENCE, pluginInstallLine } from '../core/code-intelligence.js';
import { npxLine } from '../core/command-words.js';
import type { ComposeTool } from '../core/compose-schema.js';
import { lockFilePath } from '../core/lock.js';
import { stackNames, STACKS } from '../core/schema-parts.js';
import type { ApplyResult } from './apply.js';
import type { GitState } from './git-state.js';
import { toolsLeft } from './init-compose.js';
import { guidedSteps } from './init-guided.js';
import { startCommand } from './init-report.js';
import type { InitRun } from './init-run.js';
import { stepTexts } from './init-stop-check.js';
import { nextSteps, type Step } from './look/blocks.js';
import { beside, type Content, fold, toned } from './look/lines.js';
import { building } from './look/motion.js';
import { type Theme, within } from './look/theme.js';
import { numberedSteps } from './plan-lines.js';
import type { Planned } from './run.js';
import { backupLine } from './screen.js';
import { writingGate } from './setup-screens.js';
import { besideYours } from './updated-screen.js';

const POINT = 2;
const BUILD_FIRST = 'Build your first feature: type in Claude Code';

/** What is left to do and to know once setup has written its files. */
export interface Ready {
  readonly steps: readonly Step[];
  /** The kit's versions that wait beside files of the user's. */
  readonly sidecars: readonly string[];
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

function toolLines(theme: Theme, { name, commands, warning }: ComposeTool): string[] {
  const typed = commands.map((command) => toned('command', command));
  return point(theme, `Add ${name}:`, ...typed, ...(warning === undefined ? [] : [warning]));
}

/** Everything below the finished gate: what waits for a decision before the commit, and the extras last, in quiet. */
export function readyBlocks(theme: Theme, ready: Ready, brand: Brand): string[][] {
  const { steps, sidecars, more, tools, backup, namesExtras } = ready;
  return [
    ...besideYours(theme, sidecars, brand),
    nextSteps(theme, steps),
    more.flatMap((text) => point(theme, ...stepTexts(text))),
    ...tools.map((tool) => toolLines(theme, tool)),
    backupLine(theme, backup),
    namesExtras ? fold(theme, toned('quiet', `Extras for later are in ${npxLine('setup')} --help.`)) : [],
  ];
}

/** What `setup --help` says about the extras, which setup's last screen only points to. */
export function extrasHelp(): string {
  const languages = STACKS.map((name) => stackNames([name]));
  const plugins = CODE_INTELLIGENCE.filter(({ language }) => languages.includes(language));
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
    const label = 'Start to use git and commit your files, so that you can undo things';
    return [{ label, command: 'git init' }];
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

function readyOf(run: InitRun, planned: Planned, { before, ...rest }: Ended): Ready {
  const { brand, rootReal, session } = run;
  const command = startCommand([...planned.tree.keys()]);
  return {
    ...rest,
    steps: [
      ...gitSteps(before, session.context.gitState(rootReal), brand),
      { label: 'Start Claude Code, or start it again if it is open', command: 'claude' },
      ...(command === undefined ? [] : [{ label: BUILD_FIRST, command }]),
    ],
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
