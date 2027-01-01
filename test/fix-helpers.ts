import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { Command } from 'commander';
import type { GlobalFlags, Session } from '../src/cli/context.js';
import { setupFix } from '../src/cli/fix.js';
import { runFixPropose } from '../src/cli/fix-propose.js';
import { type KeptDraft, keptDrafts, storeDrafts } from '../src/cli/fix-store.js';
import { terminalOf } from '../src/cli/look/terminal.js';
import { printError } from '../src/cli/output.js';
import type { Choice, Prompter } from '../src/cli/prompts.js';
import { BRAND } from '../src/core/brand.js';
import type { Draft } from '../src/core/fix/draft-format.js';
import { exactHash } from '../src/core/hash.js';
import { realTemp, writeFiles } from './helpers.js';
import { INFO, KIT } from './init-helpers.js';

export const LOCAL = `${BRAND.stateDir}/local`;
export const FIX = `${LOCAL}/fix`;
export const PROPOSAL = `${FIX}/proposal.json`;

/** What a `fix` command run in-process printed, and how it ended. */
export interface FixRan {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

function unused(): never {
  throw new Error('a fix command must not use this');
}

const NOBODY: Prompter = { select: unused, confirm: unused, text: unused };

/** A session as an agent's shell gives one, with nobody to ask, or as a person's does with a terminal. */
export function sessionIn(
  dir: string,
  output: Session['context']['output'],
  flags: GlobalFlags = {},
  terminal?: Prompter,
): Session {
  return {
    context: {
      output,
      terminal: terminalOf({}),
      readInfo: unused,
      loadKit: unused,
      brand: BRAND,
      cwd: dir,
      home: realTemp(),
      interactive: terminal !== undefined,
      prompter: terminal ?? NOBODY,
      gitState: unused,
      ignoredBy: unused,
      trackedFiles: unused,
      trackedFolders: unused,
      programsFor: unused,
      pluginsFor: unused,
      specKitFor: unused,
    },
    info: INFO,
    catalog: KIT,
    flags: () => flags,
    finish: unused,
  };
}

function collected(): [Session['context']['output'], Omit<FixRan, 'code'>] {
  const written = { stdout: '', stderr: '' };
  const output: Session['context']['output'] = {
    stdout: (text) => {
      written.stdout += text;
    },
    stderr: (text) => {
      written.stderr += text;
    },
  };
  return [output, written];
}

/** Runs `fix propose` in a project. */
export function propose(dir: string, flags: GlobalFlags = {}): FixRan {
  const [output, written] = collected();
  try {
    return { code: runFixPropose(sessionIn(dir, output, flags)), ...written };
  } catch (error) {
    printError(output, error, false);
    return { code: 1, ...written };
  }
}

/** How a test runs `fix`: the answers a person gives, or no terminal without them. */
export interface FixSetup {
  readonly flags?: GlobalFlags;
  /** Undefined among them is Ctrl+C. */
  readonly answers?: readonly (string | boolean | undefined)[];
  readonly whileAsking?: () => void;
  /** Runs `fix --undo` instead. */
  readonly undo?: boolean;
}

/** A run of `fix`, with each question and the answer it offered first. */
export interface Decided extends FixRan {
  readonly asked: readonly string[];
  readonly offered: readonly unknown[];
}

/** The answer of a scripted person that no question offers, for a prompt that goes wrong. */
export const UNCLEAR = 'unclear';

/** Runs `fix` in a project as a person at a terminal does, or without one. */
export async function decide(
  dir: string,
  { flags = {}, answers, whileAsking, undo = false }: FixSetup,
): Promise<Decided> {
  const left = [...(answers ?? [])];
  const [asked, offered]: [string[], unknown[]] = [[], []];
  const answer = (message: string, initial: unknown): string | boolean | undefined => {
    asked.push(message);
    offered.push(initial);
    whileAsking?.();
    if (left.length === 0) throw new Error(`fix asked "${message}" with no answer left`);
    return left.shift();
  };
  const refuse = (message: string, given: unknown): never => {
    throw new Error(`"${message}" cannot take the answer ${JSON.stringify(given)}`);
  };
  const terminal: Prompter = {
    ...NOBODY,
    select: <Value extends string>(message: string, choices: readonly Choice<Value>[], initial: Value) => {
      const given = answer(message, initial);
      const isKnown =
        given === undefined || given === UNCLEAR || choices.some(({ value }) => value === given);
      return isKnown ? Promise.resolve(given as Value | undefined) : refuse(message, given);
    },
    confirm: (message, initial) => {
      const given = answer(message, initial);
      return typeof given === 'string' ? refuse(message, given) : Promise.resolve(given);
    },
  };
  const [output, written] = collected();
  const session = sessionIn(dir, output, flags, answers === undefined ? undefined : terminal);
  const command = new Command('fix').exitOverride();
  let code = Number.NaN;
  const finish = (finished: number): void => {
    code = finished;
  };
  setupFix(command, { ...session, finish });
  try {
    await command.parseAsync(undo ? ['--undo'] : [], { from: 'user' });
    return { code, ...written, asked, offered };
  } catch (error) {
    printError(output, error, false);
    return { code: 1, ...written, asked, offered };
  }
}

/** Writes a proposal of these drafts, as the skill tells an agent to. */
export function writeProposal(dir: string, drafts: readonly Partial<Draft>[]): void {
  writeFiles(dir, { [PROPOSAL]: JSON.stringify({ draftVersion: 1, drafts }) });
}

/** Proposes these drafts in a project. */
export function proposed(dir: string, drafts: readonly Partial<Draft>[]): FixRan {
  writeProposal(dir, drafts);
  return propose(dir);
}

/** Puts drafts of a file with this text where `fix` looks, past every check of `fix propose`. */
export function plant(dir: string, drafts: readonly Draft[], text: string): void {
  storeDrafts(
    realpathSync.native(dir),
    BRAND,
    drafts.map((draft) => ({ ...draft, baseHash: exactHash(text) })),
  );
}

/** The lines that say what became of each draft. */
export function verdicts({ stdout }: FixRan): string[] {
  return stdout.split('\n').filter((line) => /^(?:stored|refused)/.test(line));
}

/** What waits for `fix` in a project. */
export function waiting(dir: string): KeptDraft[] {
  return keptDrafts(realpathSync.native(dir), BRAND);
}

/** Every path in a folder but git's own, with the bytes of each file. */
export function treeAt(dir: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(entry.parentPath, entry.name))
      .map(
        (file) => [path.relative(dir, file).split(path.sep).join('/'), readFileSync(file, 'base64')] as const,
      )
      .filter(([file]) => !file.startsWith('.git/')),
  );
}
