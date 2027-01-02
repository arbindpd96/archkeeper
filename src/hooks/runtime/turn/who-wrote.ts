import path from 'node:path';
import { exactHash, HASH } from '../../../core/hash.js';
import { isInside, readProjectFile, realOrUndefined, slashed } from '../../../system/project.js';
import { type Payload, sessionOf, stringField } from '../io.js';
import { kindsOf } from '../proof/check-kinds.js';
import { simpleCommands } from '../proof/reader.js';
import { listState, readState, removeState, writeState } from '../state.js';
import { isFeatureWork } from '../work-files.js';

/** Holds one empty file for each session whose writing nobody asked about yet, named by the session's hash. */
const WROTE = 'wrote';
/** The tools after which the hook starts, as the settings name them. Without the ends, `Write` is in `TodoWrite` too. */
export const WATCHED = '^(?:Bash|PowerShell|Edit|Write|MultiEdit|NotebookEdit|mcp__.*)$';
const SETTINGS = '.claude/settings.json';
const MOST_SETTINGS = 1_000_000;
const WEEK_MS = 7 * 24 * 3_600_000;

// A quoted word may hold line breaks, so the dot takes those too.
const READS =
  /^(?:do$|(?:do )?(?:(?:cat|cd|cut|date|diff|done|du|echo|file|find|for|grep|head|jq|ls|npm ls|pwd|rg|stat|tail|true|wc|which)(?: |$)|(?:sort|tree)(?!.* -\w*o)(?: |$)|awk (?!.*(?:system|\||-[if]))|uniq(?: -\w+)*$|sed -n [\d,$]+p(?: [^-]|$)|\S+ --version$|(?:node|npm) -v$|git(?: -C \S+| --no-pager)* (?:(?:status|log|diff|show|branch|blame|ls-files|rev-parse)(?: |$)|grep(?!.* -(?:\w*O|-op)) |remote(?: -v)?$)))/s;
// A redirection to a file, a command inside a word, and the options with which a reading command writes or asks to start one.
const WRITES = /(?<![=-])>(?!&\d| ?\/dev\/null)|`|\$\(|<\(| -(?:delete|ok|fprint|fls)| --output/;
// What `xargs` and `find -exec` start is judged as a command of its own.
const XARGS = /^xargs (?:(?:-\S*|\d+|\{\}) )*/;
const EXEC = / -exec(?:dir)? /;

// What a check is told when it has to mend files too, also in the name of a script, such as `lint:fix`.
const MENDS = /\b(?:fix|write|update)|-[wu]\b/;

// The verb of an MCP tool's name tells, unless a second one follows, as in `find_and_replace` or `search_replace`.
const LOOKS_UP =
  /^mcp__.*__(?!.*(?:[_-](?:and|or)[_-]|And|Or[A-Z]|[Rr]eplace|[Ww]rite))(?:get|list|search|read|find|query|fetch|view)(?![a-z])/;

// Claude Code's own subagents that only look, often too cleverly for the lists above. An edit under such a name counts.
const LOOKER = /^(?:Explore|Plan)$/;

function onlyReads(words: readonly string[]): boolean {
  const text = words.join(' ');
  const isCheck = kindsOf(words, []).length > 0 && !MENDS.test(text);
  const started = text.replace(XARGS, '').split(EXEC);
  return (isCheck || started.every((one) => READS.test(one))) && !WRITES.test(text);
}

function isWork(projectDir: string, payload: Payload): boolean {
  const input = payload.tool_input;
  const given = stringField(input, 'file_path') ?? stringField(input, 'notebook_path') ?? '';
  const root = realOrUndefined(projectDir);
  const file = realOrUndefined(path.resolve(projectDir, stringField(payload, 'cwd') ?? '', given));
  // A file that is gone by now may have been work.
  if (root === undefined || file === undefined) return true;
  return isInside(root, file) && isFeatureWork(slashed(path.relative(root, file)));
}

function hasWritten(projectDir: string, payload: Payload): boolean {
  const tool = stringField(payload, 'tool_name') ?? '';
  if (LOOKS_UP.test(tool)) return false;
  if (tool !== 'Bash') return isWork(projectDir, payload);
  if (LOOKER.test(stringField(payload, 'agent_type') ?? '')) return false;
  const commands = simpleCommands(stringField(payload.tool_input, 'command') ?? '');
  return commands?.every(({ words }) => onlyReads(words)) !== true;
}

const fileOf = (session: string): string => `${WROTE}/${exactHash(session)}`;

/**
 * Notes that a session wrote, since git does not say who made a change. It keeps no path and no word of a command.
 * A shell command that neither plainly reads nor only checks counts, also one that failed, as does an edit of a work
 * file. So does PowerShell, and a tool of an MCP server unless its name says that it looks something up.
 */
export function noteWrite(projectDir: string, payload: Payload): void {
  if (hasWritten(projectDir, payload)) writeState(projectDir, fileOf(sessionOf(payload)), '');
}

// A running session follows its settings, so these tell whether the hook hears of edits. Somebody may have changed them.
function hearsOfEdits(projectDir: string): boolean {
  const settings = readProjectFile(projectDir, SETTINGS, MOST_SETTINGS);
  return 'text' in settings && settings.text.includes(`"${WATCHED}"`);
}

/** Whether a session wrote what nobody asked about yet; also true where nobody can tell. */
export function mayHaveWritten(projectDir: string, session: string): boolean {
  return session === '' || readState(projectDir, fileOf(session)) !== null || !hearsOfEdits(projectDir);
}

/** Starts anew for a session whose work is settled, and removes what sessions left behind that never came back. */
export function forgetWrite(projectDir: string, session: string): void {
  removeState(projectDir, fileOf(session));
  for (const { name, savedAt } of listState(projectDir, WROTE, HASH)) {
    // One that stays costs half a second of tries, so it is the last one tried.
    if (Date.now() - savedAt > WEEK_MS && !removeState(projectDir, `${WROTE}/${name}`)) return;
  }
}
