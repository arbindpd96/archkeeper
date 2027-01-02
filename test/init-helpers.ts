import { readdirSync } from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';
import type { CliContext, PackageInfo } from '../src/cli/context.js';
import type { Programs } from '../src/cli/doctor-programs.js';
import { type GitState, gitState, ignoredBy } from '../src/cli/git-state.js';
import { kitReader, loadKit } from '../src/cli/kit.js';
import { canAsk, type Terminal, terminalOf } from '../src/cli/look/terminal.js';
import { main } from '../src/cli/main.js';
import type { Choice, Prompter } from '../src/cli/prompts.js';
import type { Brand } from '../src/core/brand.js';
import type { Catalog, KitModule, ReadKitFile } from '../src/core/loader.js';
import { render, type RenderTree } from '../src/core/render.js';
import { fixtureCopy, REPO_ROOT, tempDir, writeFiles } from './helpers.js';
import { filesUnder } from './install-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

/** The Claude Code setup a user had before init: CLAUDE.md with CRLF and its own import, AGENTS.md, settings, a skill. */
export const USER_SETUP = {
  'CLAUDE.md': '# Billing service\r\n\r\nRun make test before pushing.\r\n\r\n@AGENTS.md\r\n',
  'AGENTS.md': '# Billing service\n\nNever log card numbers.\n',
  '.claude/settings.json':
    '{\n  // Reviewed in PRs.\n  "model": "opus",\n  "permissions": { "deny": ["Read(**/.env)"] },\n}\n',
  '.claude/skills/why/SKILL.md':
    '---\nname: why\ndescription: My own notes on past decisions.\n---\n\nAsk Ada.\n',
} as const;

/**
 * Makes the `existing-claude-setup` fixture: a copy of examples/ts-app plus {@link USER_SETUP}.
 * In examples/, Claude Code would load its CLAUDE.md and skill in this repository's own sessions.
 */
export function existingClaudeSetup(): string {
  const { dir } = fixtureCopy('ts-app');
  writeFiles(dir, USER_SETUP);
  return dir;
}

const BUNDLE = /^dist\/hooks\/([a-z0-9-]+)\.mjs$/;

/**
 * Reads the kit under `root` with a one-line stand-in for each hook bundle, so a hook build changes no snapshot.
 * The real bundles have a test of their own, test/hook-bundles.test.ts.
 */
export function standInReader(root: string): ReadKitFile {
  const read = kitReader(root);
  return (file) => {
    const hook = BUNDLE.exec(file)?.[1];
    return hook === undefined ? read(file) : `// Stand-in for the ${hook} bundle that npm run build makes.\n`;
  };
}

/** The ids of this repository's modules, without the packs. */
export const MODULE_IDS = readdirSync(path.join(REPO_ROOT, 'modules'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

/** This repository's modules, packs and agents, with every file read through `read`. */
export function kitFrom(read: ReadKitFile): Catalog {
  return loadKit(REPO_ROOT, MODULE_IDS, read);
}

/** The kit as this repository ships it, loaded once, with stand-ins for its hook bundles. */
export const KIT = kitFrom(standInReader(REPO_ROOT));

/**
 * Returns the exit code init must end with on `fixture`: 0, or 2 where it leaves a sidecar to review (ADR-0014).
 * Only existing-claude-setup gets one, when the preset brings a why skill that meets the user's own.
 */
export function doneCode(fixture: string, preset: string): number {
  const knowledge = KIT.modules.get('knowledge')?.manifest.presets.includes(preset) ?? false;
  return fixture === 'existing-claude-setup' && knowledge ? 2 : 0;
}

/** The template values {@link renderedKit} renders with: no detected command, stack, folder or entry point. */
export const EMPTY_VALUES = {
  project: { reference: [] },
  map: { overview: ['- Stack: not detected'], layout: [], entryPoints: [] },
  design: { tokens: ['No tokens yet.'] },
} as const;

/** The kit's modules named by `ids` rendered for the test brand, on a TS stack with {@link EMPTY_VALUES}. */
export function renderedKit(ids: readonly string[], catalog = KIT): RenderTree {
  const modules = ids.map((id): KitModule => {
    const kit = catalog.modules.get(id);
    if (kit === undefined) throw new Error(`modules/${id} is missing`);
    return kit;
  });
  return render(modules, { stack: ['ts'], values: EMPTY_VALUES }, TEST_BRAND);
}

/** Each path `module` renders into `tree`, with its strategy and block id (empty for a whole file), in path order. */
export function moduleEntries(tree: RenderTree, module: string): string[][] {
  return [...tree].flatMap(([file, entries]) =>
    entries
      .filter((entry) => entry.module === module)
      .map((entry) => [file, entry.strategy, entry.blockId ?? '']),
  );
}

/** What `module` renders into `file` of `tree`, a whole file or its block; throws when it renders nothing there. */
export function moduleContent(tree: RenderTree, module: string, file: string): string {
  const entry = tree.get(file)?.find((candidate) => candidate.module === module);
  if (entry === undefined) throw new Error(`${module} renders nothing into ${file}`);
  return entry.content;
}

/** The package info init tests run with, so a release changes no snapshot. */
export const INFO: PackageInfo = { version: '1.0.0', description: 'Test kit.' };

/** What a test init run printed and asked, and how it ended. */
export interface InitRan {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  /** stdout and every question, in order, each question as `[? message]`. */
  readonly transcript: string;
  readonly asked: readonly string[];
  /** The answer each question in `asked` offers first, such as false for a confirm that defaults to no. */
  readonly defaults: readonly unknown[];
}

/** How a test runs init: a terminal or not, the answers to give, what git says, and the kit. */
export interface InitSetup {
  readonly interactive?: boolean;
  /** The environment that decides how the terminal looks; empty by default. */
  readonly env?: NodeJS.ProcessEnv;
  /** The terminal's bits of colour; none by default, so that texts match. */
  readonly depth?: number;
  /** The width of the terminal; without it stdout is a pipe or a file. */
  readonly columns?: number;
  /** Gets each text as it is printed on stdout, so a test can look at the project at that moment. */
  readonly onOutput?: (text: string) => void;
  /** Gets each text as it is printed on stderr. */
  readonly onWarning?: (text: string) => void;
  /** Answers in place of `answers`, for a test that needs the questions themselves. */
  readonly prompter?: Prompter;
  /** False where a terminal shows the output and a pipe or a file is the input. */
  readonly keyboard?: false;
  /** The height of the terminal's window; unknown by default. */
  readonly rows?: number;
  /** What else the window is, such as its colours; by default it has none. */
  readonly terminal?: Partial<Terminal>;
  /** Answers in the order the questions come; undefined cancels, as Ctrl+C does. */
  readonly answers?: readonly (string | boolean | undefined)[];
  /** What git says of the project, which ignores no file then, or `real` to ask it. */
  readonly git?: GitState | 'real';
  /** The files git tracks, or null for no list; by default every file in the project when init lists them. */
  readonly tracked?: readonly string[] | null;
  /** Runs each time init lists the files git tracks, so a test can count the listings. */
  readonly onTracked?: () => void;
  /** The folders init asks git about, such as `.venv`, that hold a tracked file, or null when git gives no answer. */
  readonly shipped?: readonly string[] | null;
  /** Answers which folders hold a tracked file instead of `shipped`, such as the CLI's own, which asks real git. */
  readonly trackedFolders?: CliContext['trackedFolders'];
  readonly catalog?: Catalog;
  /** Runs before each answer is given, such as an edit made while init waits. */
  readonly whileAsking?: (question: string) => void;
  /** The kit version to run as, such as a newer one after an upgrade. */
  readonly version?: string;
  /** The home folder to run with, a fresh empty one by default, so no real or repository settings reach init. */
  readonly home?: string;
  /** The brand to run as; the test brand by default. */
  readonly brand?: Brand;
  /** The programs doctor starts besides git; without them any use throws, so no test starts the real `claude`. */
  readonly programs?: Omit<Programs, 'starter'> & Partial<Programs>;
  /** Claude Code's plugins; without them none is installed and an install throws, so no test starts the real `claude`. */
  readonly plugins?: CliContext['pluginsFor'];
  /** Spec Kit; without it there is no `uv` and any start throws, so no test starts the real one. */
  readonly specKit?: CliContext['specKitFor'];
}

/** What a screen says, with no line breaks or indents, so that a test need not know where a sentence wraps. */
export function unfolded(text: string): string {
  return text.replace(/\s+/g, ' ');
}

function noPrograms(): never {
  throw new Error('this test gave no programs to start');
}

/** What setup and update ask before hooks run a command that the person has not agreed to. */
export const UNASKED_QUESTION = 'Let it run without asking?';

// A question with a yes and a no in words of its own takes the answer of a plain one, also where it offers more.
function isYesOrNo(choices: readonly Choice<string>[]): boolean {
  const values = choices.map(({ value }) => value);
  return values.includes('yes') && values.includes('no');
}

function inWords(given: unknown): unknown {
  if (typeof given !== 'boolean') return given;
  return given ? 'yes' : 'no';
}

function scriptedPrompter(setup: InitSetup, log: (question: string, initial: unknown) => void): Prompter {
  if (setup.prompter !== undefined) return setup.prompter;
  const answers = [...(setup.answers ?? [])];
  const answer = (question: string, initial: unknown): unknown => {
    log(question, initial);
    setup.whileAsking?.(question);
    if (answers.length === 0) throw new Error(`init asked "${question}" with no answer left`);
    return answers.shift();
  };
  // An answer the question cannot take fails the test, so a question init adds cannot swallow the next one's answer.
  const refuse = (question: string, given: unknown): never => {
    throw new Error(`init asked "${question}", which cannot take the answer ${JSON.stringify(given)}`);
  };
  const yesOrNo = (question: string, initial: boolean): boolean | undefined => {
    const given = answer(question, initial);
    if (given !== undefined && typeof given !== 'boolean') refuse(question, given);
    return given as boolean | undefined;
  };
  return {
    select: (message, choices, initial) => {
      const question = `${message}: ${choices.map((choice) => `${choice.label} (${choice.hint ?? ''})`).join(' | ')}`;
      if (isYesOrNo(choices)) {
        const given = answer(message, choices.length === 2 ? initial === 'yes' : initial);
        const picked = choices.find((one) => one.value === inWords(given));
        if (given !== undefined && picked === undefined) refuse(message, given);
        return Promise.resolve(picked?.value);
      }
      const given = answer(question, initial);
      const choice = choices.find(({ value }) => value === given);
      if (given !== undefined && choice === undefined) refuse(question, given);
      return Promise.resolve(choice?.value);
    },
    confirm: (message, initial) => Promise.resolve(yesOrNo(message, initial)),
    text: (message) => {
      const given = answer(message, '');
      if (given !== undefined && typeof given !== 'string') refuse(message, given);
      return Promise.resolve(given as string | undefined);
    },
  };
}

/**
 * Runs `<command> --cwd <dir> ...args` in-process with the test brand, or the setup's, as a terminal or as CI.
 * Without a command the start screen runs.
 */
export async function runCommand(
  command: string | undefined,
  dir: string,
  args: readonly string[],
  setup: InitSetup,
): Promise<InitRan> {
  const written = { stdout: '', stderr: '', transcript: '' };
  const asked: string[] = [];
  const defaults: unknown[] = [];
  const screen = {
    isTTY: setup.interactive === true,
    rows: setup.rows ?? 0,
    getColorDepth: () => setup.depth ?? 1,
  };
  const terminal = { ...terminalOf(screen, setup.env ?? {}), ...setup.terminal };
  const context: Partial<CliContext> = {
    output: {
      columns: setup.columns,
      stdout: (text) => {
        written.stdout += text;
        written.transcript += text;
        setup.onOutput?.(text);
      },
      stderr: (text) => {
        written.stderr += text;
        setup.onWarning?.(text);
      },
    },
    readInfo: () => ({ ...INFO, version: setup.version ?? INFO.version }),
    loadKit: () => setup.catalog ?? KIT,
    brand: setup.brand ?? TEST_BRAND,
    cwd: dir,
    home: setup.home ?? tempDir(),
    interactive: canAsk(terminal, { isTTY: setup.keyboard ?? screen.isTTY }),
    terminal,
    prompter: scriptedPrompter(setup, (question, initial) => {
      asked.push(question);
      defaults.push(initial);
      written.transcript += `[? ${question}]\n`;
    }),
    gitState: (root) => {
      const { git = 'clean' } = setup;
      return git === 'real' ? gitState(root) : git;
    },
    ignoredBy: (root, file) => (setup.git === 'real' ? ignoredBy(root, file) : undefined),
    trackedFiles: (root) => {
      setup.onTracked?.();
      return setup.tracked === null ? undefined : (setup.tracked ?? filesUnder(root));
    },
    trackedFolders:
      setup.trackedFolders ??
      ((_root, folders) => {
        const { shipped } = setup;
        return shipped === null ? undefined : folders.filter((folder) => shipped?.includes(folder) === true);
      }),
    programsFor: () => ({ starter: noPrograms, ...(setup.programs ?? noPrograms()) }),
    pluginsFor:
      setup.plugins ??
      (() => ({ hasSuperpowers: () => false, installed: () => undefined, installSuperpowers: noPrograms })),
    specKitFor:
      setup.specKit ??
      (() => ({
        isSetUp: () => false,
        unsafe: () => undefined,
        hasUv: () => false,
        installCli: noPrograms,
        setUp: noPrograms,
      })),
  };
  const words = command === undefined ? [] : [command];
  const code = await main([...words, '--cwd', dir, ...args], context);
  return { code, ...written, asked, defaults };
}

/** Runs the program without a command, `--cwd <dir> ...args`, in-process with the test brand, as a terminal or as CI. */
export async function runStart(
  dir: string,
  args: readonly string[] = [],
  setup: InitSetup = {},
): Promise<InitRan> {
  return runCommand(undefined, dir, args, setup);
}

/** Runs `init --cwd <dir> ...args` in-process with the test brand, as a terminal or as CI. */
export async function runInit(
  dir: string,
  args: readonly string[] = [],
  setup: InitSetup = {},
): Promise<InitRan> {
  return runCommand('init', dir, args, setup);
}

/** A copy of an example project in which `init --yes` has run and succeeded. */
export async function initialisedProject({
  fixture = 'ts-app',
  args = [],
  brand = TEST_BRAND,
  catalog = KIT,
}: { fixture?: string; args?: readonly string[]; brand?: Brand; catalog?: Catalog } = {}): Promise<string> {
  const { dir } = fixtureCopy(fixture);
  expect((await runInit(dir, ['--yes', ...args], { brand, catalog })).code).toBe(0);
  return dir;
}

/** Runs `update --cwd <dir> ...args` in-process with the test brand, as a terminal or as CI, only in a temp folder. */
export async function runUpdate(
  dir: string,
  args: readonly string[] = [],
  setup: InitSetup = {},
): Promise<InitRan> {
  return runCommand('update', dir, args, setup);
}

/** Runs `uninstall --cwd <dir> ...args` in-process with the test brand, as a terminal or as CI, only in a temp folder. */
export async function runUninstall(
  dir: string,
  args: readonly string[] = [],
  setup: InitSetup = {},
): Promise<InitRan> {
  return runCommand('uninstall', dir, args, setup);
}

/** Runs `modules --cwd <dir> ...args` in-process with the test brand, as a terminal or as CI, only in a temp folder. */
export async function runModules(
  dir: string,
  args: readonly string[] = [],
  setup: InitSetup = {},
): Promise<InitRan> {
  return runCommand('modules', dir, args, setup);
}

/** Runs `tokens --cwd <dir> ...args` in-process with the test brand, as a terminal or as CI, only in a temp folder. */
export async function runTokens(
  dir: string,
  args: readonly string[],
  setup: InitSetup = {},
): Promise<InitRan> {
  return runCommand('tokens', dir, args, setup);
}

/** Runs `doctor --cwd <dir> ...args` in-process with the test brand, or the setup's, and the setup's programs. */
export async function runDoctor(
  dir: string,
  args: readonly string[] = [],
  setup: InitSetup = {},
): Promise<InitRan> {
  return runCommand('doctor', dir, args, setup);
}
