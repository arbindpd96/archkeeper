import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import type { GlobalFlags, Session } from '../src/cli/context.js';
import { runFixPropose } from '../src/cli/fix-propose.js';
import { type KeptDraft, keptDrafts } from '../src/cli/fix-store.js';
import { printError } from '../src/cli/output.js';
import { BRAND } from '../src/core/brand.js';
import type { Draft } from '../src/core/fix-plan.js';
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
  throw new Error('fix propose must not use this');
}

/** A session as an agent's shell gives one: with no terminal and nobody to ask. */
export function sessionIn(
  dir: string,
  output: Session['context']['output'],
  flags: GlobalFlags = {},
): Session {
  return {
    context: {
      output,
      readInfo: unused,
      loadKit: unused,
      brand: BRAND,
      cwd: dir,
      home: realTemp(),
      interactive: false,
      prompter: { select: unused, confirm: unused, text: unused },
      gitState: unused,
      trackedFiles: unused,
      trackedFolders: unused,
      programsFor: unused,
      pluginsFor: unused,
    },
    info: INFO,
    catalog: KIT,
    flags: () => flags,
    finish: unused,
  };
}

/** Runs `fix propose` in a project. */
export function propose(dir: string, flags: GlobalFlags = {}): FixRan {
  const written = { stdout: '', stderr: '' };
  const output: Session['context']['output'] = {
    stdout: (text) => {
      written.stdout += text;
    },
    stderr: (text) => {
      written.stderr += text;
    },
  };
  try {
    return { code: runFixPropose(sessionIn(dir, output, flags)), ...written };
  } catch (error) {
    printError(output, error, false);
    return { code: 1, ...written };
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
