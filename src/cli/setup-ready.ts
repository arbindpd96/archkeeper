import type { Brand } from '../core/brand.js';
import { CODE_INTELLIGENCE, type CodeIntelligence, pluginInstallLine } from '../core/code-intelligence.js';
import { npxLine } from '../core/command-words.js';
import type { ComposeTool } from '../core/compose-schema.js';
import { lockFilePath } from '../core/lock.js';
import { MCP_FILE, SETTINGS_FILE } from '../core/manifest-schema.js';
import type { Stack } from '../core/schema-parts.js';
import type { ApplyResult } from './apply.js';
import type { GitState } from './git-state.js';
import { toolsLeft } from './init-compose.js';
import { guidedSteps } from './init-guided.js';
import { startCommand } from './init-report.js';
import type { InitRun } from './init-run.js';
import { sandboxSettingsFile } from './init-sandbox.js';
import { nextSteps, type Step } from './look/blocks.js';
import { beside, fold, toned } from './look/lines.js';
import { building } from './look/motion.js';
import { type Theme, within } from './look/theme.js';
import { numberedSteps, sidecarLines } from './plan-lines.js';
import type { Planned } from './run.js';
import { writingGate } from './setup-screens.js';

const POINT = 2;
const LANGUAGES: Readonly<Record<Stack, string>> = { ts: 'TypeScript and JavaScript', python: 'Python' };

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
  /** Kit versions of JSON files that wait for another reason, which has a remedy of its own. */
  readonly waitingJson: readonly string[];
  /** Steps that come only with a reason, such as a linter's missing packages. */
  readonly more: readonly string[];
  /** Tools by others that the config composes with and nobody has added yet. */
  readonly tools: readonly ComposeTool[];
  readonly languages: readonly CodeIntelligence[];
  readonly offersSandbox: boolean;
  readonly offersTools: boolean;
}

function pointed(theme: Theme, lines: readonly string[]): string[] {
  const room = within(theme, theme.width - POINT);
  return lines.flatMap((line) => beside(theme.signs.note, POINT, fold(room, line)));
}

function waitingLines(
  theme: Theme,
  { waiting, waitingJson }: Ready,
  { sidecarSuffix, ...brand }: Brand,
): string[][] {
  const files = waiting.map(({ file, isChanged }) => [
    ...fold(theme, toned('look', file)),
    ...fold(
      theme,
      `${isChanged ? '' : 'Yours is unchanged. '}Ours is next to it and ends in ${sidecarSuffix}.`,
    ),
  ]);
  const how = [
    ...fold(theme, 'Take what you want from ours, delete it, then run:'),
    ...fold(theme, toned('command', npxLine('update'))),
  ];
  const json = sidecarLines(waitingJson, { ...brand, sidecarSuffix }).flatMap((line) =>
    fold(theme, line.trim()),
  );
  return [...files, ...(files.length === 0 ? [] : [how]), json];
}

function toolLines(theme: Theme, { name, commands, warning }: ComposeTool): string[] {
  const room = within(theme, theme.width - POINT);
  const lines = [
    ...fold(room, `Add ${name}:`),
    ...commands.flatMap((command) => fold(room, toned('command', command))),
    ...(warning === undefined ? [] : fold(room, warning)),
  ];
  return beside(theme.signs.note, POINT, lines);
}

function optional(theme: Theme, sentence: string, command: string): string[] {
  return [...fold(theme, toned('quiet', sentence)), ...fold(theme, toned('command', command))];
}

/** Everything below the finished gate: the steps, what waits for a decision, and what is optional, last of all. */
export function readyBlocks(theme: Theme, ready: Ready, brand: Brand): string[][] {
  const { steps, more, tools, languages, offersSandbox, offersTools } = ready;
  return [
    nextSteps(theme, steps),
    ...waitingLines(theme, ready, brand),
    pointed(theme, more),
    ...tools.map((tool) => toolLines(theme, tool)),
    ...languages.map((known) =>
      optional(
        theme,
        `Optional: Claude can jump to definitions in ${known.language}. It needs ${known.binary} on this computer. ` +
          'Then type in Claude Code:',
        pluginInstallLine(known),
      ),
    ),
    offersSandbox
      ? optional(
          theme,
          'Optional: the sandbox limits what commands can reach. Type in Claude Code:',
          '/sandbox',
        )
      : [],
    offersTools
      ? optional(
          theme,
          'Optional, by others: Superpowers and Spec Kit. --with adds them, see:',
          `${npxLine('setup')} --help`,
        )
      : [],
  ];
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
}

// The offers come once, with the first setup of a project.
function offers(run: InitRun, { existing, stack }: Planned): Pick<Ready, 'languages' | 'offersSandbox'> {
  if (existing !== undefined) return { languages: [], offersSandbox: false };
  const { home, terminal } = run.session.context;
  const names = stack.map((id) => LANGUAGES[id]);
  return {
    languages: CODE_INTELLIGENCE.filter(({ language }) => names.includes(language)),
    offersSandbox: terminal.platform !== 'win32' && sandboxSettingsFile(run.rootReal, home) === undefined,
  };
}

function readyOf(run: InitRun, planned: Planned, { before, sidecars, more }: Ended): Ready {
  const { brand, rootReal, session } = run;
  const json = [SETTINGS_FILE, MCP_FILE].map((file) => `${file}${brand.sidecarSuffix}`);
  const waiting = sidecars
    .filter((sidecar) => !json.includes(sidecar))
    .map((sidecar) => sidecar.slice(0, -brand.sidecarSuffix.length))
    .map((file) => ({ file, isChanged: planned.plan.writes.has(file) }));
  const start = startCommand([...planned.tree.keys()]);
  return {
    steps: [
      ...gitSteps(before, session.context.gitState(rootReal), brand),
      { label: 'Start Claude Code, or start it again if it is open', command: 'claude' },
      ...(start === undefined ? [] : [{ label: 'Type in Claude Code', command: start }]),
    ],
    waiting,
    waitingJson: sidecars.filter((sidecar) => json.includes(sidecar)),
    more,
    tools: toolsLeft(planned, session.catalog.compose),
    ...offers(run, planned),
    offersTools: !hasChosenTools(run, planned),
  };
}

function hasChosenTools({ flags }: InitRun, { existing }: Planned): boolean {
  return flags.with !== undefined || flags.installSuperpowers === true || existing?.raw.compose !== undefined;
}

/** Tells a person what to do next; a newcomer's `--guided` run ends with its own three plain steps instead. */
export function showReady(run: InitRun, planned: Planned, ended: Ended): void {
  const { theme, show } = run.asking.report;
  const ready = readyOf(run, planned, ended);
  const guided = guidedSteps(run, planned);
  if (guided === undefined) {
    show(...readyBlocks(theme, ready, run.brand));
    return;
  }
  const only = { ...ready, steps: [], languages: [], offersSandbox: false, offersTools: false };
  show(
    ...readyBlocks(theme, only, run.brand),
    numberedSteps(guided).map((line) => line.trim()),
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
  const stage = { theme, rows: terminal.rows, write: output.stdout, keyboard: process.stdin };
  return building(
    stage,
    files.length,
    (scene) => writingGate(theme, scene, { files: files.length, replaced, waiting }, brand),
    (report) => {
      let done = 0;
      return apply((file) => {
        if (file === lockFilePath(brand)) report(files.length, 'the record of every file');
        else if (!isOurs(file)) report(done++, file);
      });
    },
  );
}
