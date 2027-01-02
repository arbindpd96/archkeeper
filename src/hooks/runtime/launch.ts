import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { BRAND } from '../../core/brand.js';
import {
  type Answer,
  type HookInput,
  type HookStreams,
  noAnswer,
  type Payload,
  permission,
  readInput,
  respond,
} from './io.js';
import { isRecord } from '../../core/text.js';
import { projectDirOf, slashed } from '../../system/project.js';

/** What a hook does when it cannot do its job (ADR-0015): `ask` the user, or `open`, which lets the action go on. */
export type FailurePolicy = 'ask' | 'open';

/** Where a hook runs: the project folder Claude Code names and the user's home folder. */
export interface HookContext {
  readonly projectDir: string;
  readonly home: string;
  /** When the hook's process started, in milliseconds. */
  readonly startedAt?: number;
}

/**
 * What a hook's answer does, as its self-test samples name it.
 * `allow` is no output, which lets the call go on. `message` is a message for the user alone.
 * `context` is text for Claude, as JSON or plain.
 */
export type Outcome = 'allow' | 'ask' | 'deny' | 'context' | 'block' | 'message' | 'refuse';

/** A sample payload embedded in a hook, the files its project holds, and the outcome `--self-test` expects. */
export interface Sample {
  readonly name: string;
  readonly payload: Payload;
  readonly expect: Outcome;
  /** Text files written into the sample's project before the hook answers, by project-relative path. */
  readonly files?: Readonly<Record<string, string>>;
}

/** A hook's logic, loaded lazily so that a failure while loading it still meets its failure policy. */
export interface HookModule {
  readonly answer: (input: HookInput, context: HookContext) => Answer;
  readonly samples: readonly Sample[];
}

/** Where one `--self-test` sample runs, and how to remove that folder once the hook has answered. */
export interface SampleRun {
  readonly context: HookContext;
  readonly remove: () => void;
}

/** What a launch reads and writes, so tests run a hook in-process. */
export interface LaunchIo {
  readonly argv: readonly string[];
  readonly input: () => HookInput;
  readonly context: () => HookContext;
  /**
   * A fresh temp folder that is the project of one `--self-test` sample.
   * In the real project its config would change the answer, and the sample would leave its state there.
   */
  readonly sampleRun: () => SampleRun;
  readonly streams: HookStreams;
}

function homeFolder(): string {
  try {
    return homedir();
  } catch {
    return '';
  }
}

// A folder left behind in the temp folder costs nothing, so failing to remove it is noted, not a failed sample.
function tempProject(): SampleRun {
  const projectDir = mkdtempSync(path.join(tmpdir(), `${BRAND.npmName}-self-test-`));
  const remove = (): void => {
    try {
      rmSync(projectDir, { recursive: true, force: true });
    } catch {
      process.stderr.write(`could not remove the self-test folder ${slashed(projectDir)}\n`);
    }
  };
  return { context: { projectDir, home: homeFolder() }, remove };
}

/** The launch IO of a hook process: its arguments, stdin, environment and standard streams. */
export function processIo(): LaunchIo {
  return {
    argv: process.argv.slice(2),
    input: readInput,
    context: () => ({
      projectDir: projectDirOf(process.env, process.cwd()),
      home: homeFolder(),
      startedAt: Math.floor(performance.timeOrigin),
    }),
    sampleRun: tempProject,
    streams: {
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
    },
  };
}

/** Names what an answer does, in the words of a sample's `expect`. */
export function outcomeOf(answer: Answer): Outcome {
  if (answer.kind === 'refuse') return 'refuse';
  const output = answer.output ?? {};
  const plain = { additionalContext: answer.plain };
  const specific: Payload = isRecord(output.hookSpecificOutput) ? output.hookSpecificOutput : plain;
  const decision = specific.permissionDecision;
  if (decision === 'ask' || decision === 'deny' || decision === 'allow') return decision;
  if (typeof specific.additionalContext === 'string') return 'context';
  if (output.decision === 'block') return 'block';
  return typeof output.systemMessage === 'string' ? 'message' : 'allow';
}

function writeSampleFiles(projectDir: string, files: Readonly<Record<string, string>>): void {
  for (const [relative, text] of Object.entries(files)) {
    const file = path.join(projectDir, ...relative.split('/'));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}

function sampleOutcome(hook: HookModule, sample: Sample, io: LaunchIo): Outcome {
  const run = io.sampleRun();
  try {
    writeSampleFiles(run.context.projectDir, sample.files ?? {});
    return outcomeOf(hook.answer({ payload: sample.payload }, run.context));
  } finally {
    run.remove();
  }
}

function selfTest(name: string, hook: HookModule, io: LaunchIo): number {
  const failures = hook.samples.flatMap((sample) => {
    const got = sampleOutcome(hook, sample, io);
    return got === sample.expect ? [] : [`${name}: ${sample.name}: expected ${sample.expect}, got ${got}`];
  });
  for (const failure of failures) io.streams.stdout(`FAIL ${failure}\n`);
  const passed = hook.samples.length - failures.length;
  io.streams.stdout(`${name}: ${String(passed)} of ${String(hook.samples.length)} samples passed\n`);
  return failures.length === 0 && hook.samples.length > 0 ? 0 : 1;
}

function failure(name: string, policy: FailurePolicy, error: unknown): Answer {
  const kind = error instanceof Error ? error.name : typeof error;
  const note = `${name}: could not do its job (${kind})`;
  if (policy === 'open') return noAnswer(note);
  const asks = permission('ask', `${name} could not check this call, so it asks. Confirm with the user.`);
  return { ...asks, note };
}

/**
 * Runs a hook on the payload from stdin, or on its samples with `--self-test`, and returns the exit code.
 * A hook that cannot load, or throws, answers as its failure policy says (ADR-0015). Claude Code alone would let the
 * action go on after a crash.
 */
export async function launch(
  name: string,
  policy: FailurePolicy,
  load: () => Promise<HookModule>,
  io: LaunchIo = processIo(),
): Promise<number> {
  try {
    const hook = await load();
    if (io.argv.includes('--self-test')) return selfTest(name, hook, io);
    return respond(hook.answer(io.input(), io.context()), io.streams);
  } catch (error) {
    if (io.argv.includes('--self-test')) {
      io.streams.stdout(`FAIL ${name}: the hook could not run its samples\n`);
      return 1;
    }
    return respond(failure(name, policy, error), io.streams);
  }
}
