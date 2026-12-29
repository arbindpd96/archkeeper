import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import type { GlobalFlags, Session } from '../src/cli/context.js';
import { runFix } from '../src/cli/fix.js';
import { runFixPropose } from '../src/cli/fix-propose.js';
import { type KeptDraft, keptDrafts, storeDrafts } from '../src/cli/fix-store.js';
import { printError } from '../src/cli/output.js';
import type { Prompter } from '../src/cli/prompts.js';
import { BRAND } from '../src/core/brand.js';
import type { Draft } from '../src/core/fix-plan.js';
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

function sessionIn(dir: string, flags: GlobalFlags, terminal?: Prompter): [Session, Omit<FixRan, 'code'>] {
  const written = { stdout: '', stderr: '' };
  const output: Session['context']['output'] = {
    stdout: (text) => {
      written.stdout += text;
    },
    stderr: (text) => {
      written.stderr += text;
    },
  };
  const context: Session['context'] = {
    output,
    readInfo: unused,
    loadKit: unused,
    brand: BRAND,
    cwd: dir,
    home: realTemp(),
    interactive: terminal !== undefined,
    prompter: terminal ?? NOBODY,
    gitState: unused,
    trackedFiles: unused,
    trackedFolders: unused,
    programsFor: unused,
    pluginsFor: unused,
  };
  return [{ context, info: INFO, catalog: KIT, flags: () => flags, finish: unused }, written];
}

/** Runs `fix propose` in a project, as an agent's shell does: with no terminal and nobody to ask. */
export function propose(dir: string, flags: GlobalFlags = {}): FixRan {
  const [session, written] = sessionIn(dir, flags);
  try {
    return { code: runFixPropose(session), ...written };
  } catch (error) {
    printError(session.context.output, error, false);
    return { code: 1, ...written };
  }
}

/** How a test runs `fix`: the answers a person gives, or no terminal without them. */
export interface FixSetup {
  readonly flags?: GlobalFlags;
  /** Undefined among them is Ctrl+C. */
  readonly answers?: readonly (string | undefined)[];
  readonly whileAsking?: () => void;
}

/** A run of `fix`, with the answer that each question offered first. */
export interface Decided extends FixRan {
  readonly offered: readonly unknown[];
}

/** Runs `fix` in a project as a person at a terminal does, or without one. */
export async function decide(dir: string, { flags = {}, answers, whileAsking }: FixSetup): Promise<Decided> {
  const left = [...(answers ?? [])];
  const offered: unknown[] = [];
  const terminal: Prompter = {
    ...NOBODY,
    select: (message, choices, initial) => {
      offered.push(initial);
      whileAsking?.();
      if (left.length === 0) throw new Error(`fix asked "${message}" with no answer left`);
      const given = left.shift();
      const choice = choices.find(({ value }) => value === given);
      if (given !== undefined && choice === undefined) throw new Error(`"${message}" cannot take "${given}"`);
      return Promise.resolve(choice?.value);
    },
  };
  const [session, written] = sessionIn(dir, flags, answers === undefined ? undefined : terminal);
  try {
    return { code: await runFix(session), ...written, offered };
  } catch (error) {
    printError(session.context.output, error, false);
    return { code: 1, ...written, offered };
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
