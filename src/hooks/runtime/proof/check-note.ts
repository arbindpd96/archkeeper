import { exactHash } from '../../../core/hash.js';
import { isRecord } from '../../../core/text.js';
import type { Git } from '../../../system/git.js';
import { realOrUndefined } from '../../../system/project.js';
import type { ToolRun } from '../../../system/tools.js';
import { type HookInput, type Payload, sessionOf, stringField } from '../io.js';
import type { HookContext } from '../launch.js';
import { readModuleOptions, stringListOption } from '../options.js';
import { isFeatureWork } from '../work-files.js';
import { ANSI, FAILURE_LINE, MAKE_RAN_NOTHING, saysFailed, saysPassed } from './failed-output.js';
import { fileIds, noteRuns, type Run, shortId } from './ledger.js';
import { whileNoting } from './noting.js';
import { type Check, checkId, checksIn, commitsIn } from './reader.js';
import { changeGit, modifiedAt, newest, timeOf } from './work-change.js';

const PROOF_MODULE = 'proof';
const FAILED = 'PostToolUseFailure';
const COMMIT_FILES = 'diff-tree --root -r --numstat --no-renames -z --relative'.split(' ');
// Where HEAD went, the newest move first: the commit and how it came about.
const MOVES = 'log -g -n 50 --no-show-signature --format=%H%x09%gs HEAD'.split(' ');

const NUMBER = /0x[0-9a-f]+|\d+(?:\.\d+)?/gi;
const FIRST_FAILURES = 20;
const LAST_LINES = 10;

/** What the note of one shell command added to the list. */
export interface Noted {
  readonly runs: readonly Run[];
  /** Why something could not be noted or read, for the hook to report on stderr. */
  readonly problem?: string | undefined;
}

// Numbers, such as times, differ from run to run, so two runs with the same error compare without them.
function signatureOf(error: string): string {
  const lines = error
    .replace(ANSI, '')
    .split('\n')
    .map((line) => line.replace(NUMBER, '#').trim())
    .filter((line) => line !== '');
  const failures = lines.filter((line) => FAILURE_LINE.test(line)).slice(0, FIRST_FAILURES);
  return shortId(exactHash((failures.length > 0 ? failures : lines.slice(-LAST_LINES)).join('\n')));
}

// A command in the background has only started when the hook runs, so its result is not known.
function isInBackground({ tool_input: input, tool_response: response }: Payload): boolean {
  const isAsked = isRecord(input) && input.run_in_background === true;
  return isAsked || stringField(response, 'backgroundTaskId') !== undefined;
}

// After `||` a check runs only when the command before it failed, so a line that passed does not say that it ran.
function certainlyRan({ own, fallback }: Check, failed: boolean): boolean {
  return !fallback || (failed && own);
}

// Claude's shell stays in the folder it went to, and the same command there runs other tests.
function ranInProject(payload: Payload, projectDir: string): boolean {
  const cwd = stringField(payload, 'cwd');
  return cwd === undefined || realOrUndefined(cwd) === realOrUndefined(projectDir);
}

// Claude goes on while this hook runs, so a save that comes before the note is written still comes after the check.
const endOf = ({ startedAt }: HookContext): number => startedAt ?? Date.now();

function checkRuns(payload: Payload, checks: readonly Check[], context: HookContext): Run[] {
  const failed = payload.hook_event_name === FAILED;
  const isInProject = ranInProject(payload, context.projectDir);
  const isKnown = !isInBackground(payload);
  const shared = { at: endOf(context), session: sessionOf(payload) };
  // A command that failed has its output in the error.
  const from: Payload = { ...payload, ...(isRecord(payload.tool_response) && payload.tool_response) };
  const streams = ['error', 'stdout', 'stderr'].map((name) => stringField(from, name) ?? '');
  const failure = {
    ok: false,
    signature: signatureOf(streams.join('\n')),
    prompt: stringField(payload, 'prompt_id'),
  };
  // With two test runs in one line, the output does not tell which of them failed.
  const isOne = isKnown && checks.filter(({ kind }) => kind === 'test').length === 1;
  const isTold = isOne && saysFailed(...streams);
  const line = stringField(payload.tool_input, 'command') ?? '';
  const isWhole = from.interrupted !== true;
  const isGreen = isOne && !failed && isWhole && saysPassed(line, streams.join('\n'));
  const isIdle = MAKE_RAN_NOTHING.test(`${streams.join('\n')}\n`.replaceAll('\r', ''));
  const resultOf = ({ kind, own, last }: Check): Pick<Run, 'ok' | 'signature' | 'prompt'> => {
    // A line that failed may have failed at a command after the check.
    const isItsOwn = own && isKnown && (last || !failed);
    if (isItsOwn) return failed ? failure : { ok: isWhole || null };
    if (kind !== 'test') return { ok: null };
    return isTold ? failure : { ok: isGreen || null };
  };
  return checks
    .filter((check) => certainlyRan(check, failed) && !(isIdle && check.words.includes('make')))
    .map((check) => ({
      ...shared,
      kind: check.kind,
      id: checkId(check.words),
      alone: check.alone && isInProject,
      ...resultOf(check),
    }));
}

// A row is `added`, `deleted` and the path, with a tab between them, and `-` for both where the file is not text.
function committedFile(row: string): { readonly file: string; readonly lines: number } {
  const [added, deleted, ...file] = row.split('\t');
  return { file: file.join('\t'), lines: Number(added) + Number(deleted) };
}

interface Made {
  readonly id: string;
  /** The commit that an amended one took the place of. */
  readonly replaces?: string | undefined;
}

// A line may make several commits, amend one, or leave for another branch after it. Without a list of moves, it is HEAD.
function madeCommits(git: Git, count: number): Made[] {
  const shown = git(MOVES);
  const moves = shown.status === 0 ? shown.stdout.split('\n').map((move) => move.split('\t')) : [];
  const made = moves.flatMap(([id = '', how = ''], at): Made[] =>
    how.startsWith('commit')
      ? [{ id, replaces: how.startsWith('commit (amend)') ? moves[at + 1]?.[0] : undefined }]
      : [],
  );
  return made.length > 0 ? made.slice(0, count).reverse() : [{ id: 'HEAD' }];
}

function commitRuns(projectDir: string, session: string, count: number): Run[] {
  const git = changeGit(projectDir);
  return git === undefined
    ? []
    : madeCommits(git, count).flatMap((made) =>
        commitRun(projectDir, session, made, git([...COMMIT_FILES, made.id])),
      );
}

// The save times of what a commit holds, so that a check which ran before it still counts after it.
function commitRun(projectDir: string, session: string, { id, replaces }: Made, shown: ToolRun): Run[] {
  if (shown.status !== 0) return [];
  const [head = id, ...rows] = shown.stdout.split('\0').filter((part) => part !== '');
  const work = rows.map(committedFile).filter(({ file }) => isFeatureWork(file));
  if (work.length === 0) return [];
  const changedAt = newest(work.map(({ file }) => modifiedAt(projectDir, file)));
  const kept = work.flatMap(({ file }) => timeOf(projectDir, file) ?? []);
  const sum = work.reduce((total, file) => total + file.lines, 0);
  // A file that is not text makes the sum NaN, which JSON cannot hold.
  const lines = sum >= 0 ? sum : undefined;
  const run: Run = {
    at: Date.now(),
    session,
    kind: 'commit',
    alone: true,
    ok: true,
    id: shortId(head),
    replaces: replaces && shortId(replaces),
    changedAt,
    keptAt: kept.length < work.length ? newest(kept) : undefined,
    lines,
    files: fileIds(work.map(({ file }) => file)),
  };
  return [run];
}

function ownChecks(projectDir: string): { readonly extra: readonly string[]; readonly problem?: string } {
  const options = readModuleOptions(projectDir, PROOF_MODULE);
  if ('problem' in options) return { extra: [], problem: `could not read the config: ${options.problem}` };
  const extra = stringListOption(options.values, 'checks');
  return extra === undefined
    ? { extra: [], problem: `options.${PROOF_MODULE}.checks is not a list of commands` }
    : { extra };
}

/**
 * Notes which checks a finished shell command ran and how they ended, and a commit.
 * Claude Code gives no exit code, so the event is the result. No word of the command and no output is kept.
 * The list is started also when there is nothing to note, and an interrupted command leaves it alone.
 */
export function noteAfter({ payload }: HookInput, context: HookContext): Noted {
  const { projectDir } = context;
  const line = stringField(payload.tool_input, 'command');
  if (line === undefined || payload.tool_name !== 'Bash' || payload.is_interrupt === true) {
    return { runs: [] };
  }
  const { extra, problem } = ownChecks(projectDir);
  const isDone = payload.hook_event_name !== FAILED && !isInBackground(payload);
  const count = isDone ? commitsIn(line) : 0;
  const checks = checkRuns(payload, checksIn(line, extra), context);
  const note = (): Noted => {
    const runs = [...checks, ...(count > 0 ? commitRuns(projectDir, sessionOf(payload), count) : [])];
    const saved = noteRuns(projectDir, runs);
    return saved.written ? { runs, problem } : { runs: [], problem: saved.problem };
  };
  return checks.length + count > 0 ? whileNoting(projectDir, note) : note();
}
