import { joined } from '../paths.js';
import { lineAt } from '../token-places.js';
import { type FrontmatterField, readFrontmatter } from './frontmatter.js';
import { ALLOWED_TOOLS, isOwnFile, type KitFile, type KitSkills } from './kit-files.js';
import { AGENT_KEYS, type KeyRule, type KnownKeys, SKILL_KEYS, UNKNOWN_KEY } from './known-frontmatter.js';
import { MAX_LISTED, type Tally } from './listing.js';
import { shownText } from '../shown.js';
import type { InspectView } from './view.js';

type Sink = Pick<Tally, 'add' | 'skip'>;

const MARKDOWN = /\.md$/i;
const SCRIPT = /\.[cm]?[jt]s$/i;
/** Where a command starts that runs as a skill loads: `!` and a code span after white space, or a fence with `!`. */
const OPENING = /(?<!\S)!(?=`)|`(?=``!)/g;
/** `SKILL.md` in any letters, also those that only some file systems take for it. */
const SKILL_FILE = /(?:^|\/)skill\.md$/iu;

function writtenValue({ value, nested }: FrontmatterField): string {
  return [value, ...nested.map((line) => line.trim())].filter((part) => part !== '').join(' ');
}

function addField(tally: Sink, file: string, field: FrontmatterField, rule: KeyRule | undefined): void {
  const place = { file, line: field.line, kit: false };
  if (rule === undefined) {
    tally.add({ ...UNKNOWN_KEY, ...place, text: shownText(field.key) });
    return;
  }
  const { shows, quiet, ...words } = rule;
  const value = writtenValue(field);
  if (quiet?.has(value) === true) return;
  tally.add({ ...words, ...place, ...(shows ? { text: shownText(value) } : {}) });
}

function addFrontmatter(tally: Sink, file: string, text: string, known: KnownKeys): void {
  const read = readFrontmatter(text);
  if (!read.ok) {
    const { line, reason, problem } = read;
    tally.skip({ file, line, reason, problem });
    return;
  }
  for (const field of read.fields) {
    const rule = known.get(field.key);
    if (rule !== null) addField(tally, file, field, rule);
  }
}

// The command behind an opening; a fence without an end goes on to the end of the text, and a span needs both signs.
function commandAt(text: string, opening: number): string | undefined {
  const isFence = text.charAt(opening) === '`';
  const start = opening + (isFence ? '```!'.length : '!`'.length);
  const end = text.indexOf(isFence ? '```' : '`', start);
  if (end === -1) return isFence ? text.slice(start) : undefined;
  return isFence || end > start ? text.slice(start, end) : undefined;
}

// The whole file is searched, since Claude Code loads a skill whose frontmatter it cannot read as plain text. Each
// opening counts by itself, also one inside the command before it: readers may differ on where that one ends.
function addInjected(tally: Sink, file: string, text: string): void {
  let line = 1;
  let from = 0;
  let count = 0;
  for (const { index } of text.matchAll(OPENING)) {
    const command = commandAt(text, index);
    if (command === undefined) continue;
    const between = text.slice(from, index);
    line += lineAt(between, between.length) - 1;
    from = index;
    count += 1;
    tally.add({
      id: 'injected-command',
      kind: 'runs',
      file,
      line,
      problem: 'a shell command that runs as this skill or command loads',
      why: 'It never asks: it runs wherever a permission rule or `allowed-tools` covers it.',
      fix: 'open the file at this line and read the whole command.',
      // No list holds more of one file, and they sort by their line, so the text of the others is never seen.
      ...(count <= MAX_LISTED ? { text: shownText(command.trim()) } : {}),
      kit: false,
    });
  }
}

function addPrompt(view: InspectView, tally: Sink, file: string, kit?: KitFile): void {
  const read = view.read(file);
  if (read.kind !== 'text') return;
  const isKit = kit !== undefined && isOwnFile(view, file, kit);
  addFrontmatter(isKit ? markedAsKit(tally) : tally, file, read.text, SKILL_KEYS);
  addInjected(tally, file, read.text);
}

// Only the tools it allows are marked, since that is all a skill of the kit is known to do.
function markedAsKit({ add, skip }: Sink): Sink {
  return {
    add: (finding) => {
      add({ ...finding, kit: finding.id === ALLOWED_TOOLS });
    },
    skip,
  };
}

function addAgent(view: InspectView, tally: Sink, file: string): void {
  const read = view.read(file);
  if (read.kind === 'text') addFrontmatter(tally, file, read.text, AGENT_KEYS);
}

function addSkillPlugin(view: InspectView, tally: Sink, folder: string): void {
  const file = `${folder}/.claude-plugin/plugin.json`;
  if (view.kindOf(file) !== 'file') return;
  tally.add({
    id: 'skill-plugin',
    kind: 'runs',
    file,
    line: null,
    problem: 'a skill folder that Claude Code loads as a plugin, with its own hooks, agents and servers',
    why: 'Nobody has to install it: it loads once you trust the folder.',
    fix: 'read every file of this skill folder.',
    kit: false,
  });
}

// Where the file system takes such a name for `SKILL.md`, that one was read, and no other can lie beside it.
function skipLookalikes(view: InspectView, tally: Sink, files: readonly string[]): void {
  const all = new Set(files);
  for (const file of files) {
    if (!SKILL_FILE.test(file) || file.endsWith('/SKILL.md')) continue;
    const exact = file.replace(SKILL_FILE, '/SKILL.md');
    if (!all.has(exact) && view.kindOf(exact) !== 'absent') continue;
    const problem = 'its name is SKILL.md in other letters, and Claude Code may or may not read it.';
    tally.skip({ file, line: null, reason: 'other-letters', problem });
  }
}

function addWorkflow(tally: Sink, file: string): void {
  tally.add({
    id: 'workflow',
    kind: 'runs',
    file,
    line: null,
    problem: 'a saved workflow, a script that starts agents',
    why: 'In some permission modes it starts without asking.',
    fix: 'read the script.',
    kit: false,
  });
}

/**
 * Adds what the skills, commands, agents and saved workflows of every `.claude/` folder would run or allow.
 * It looks for skills deeper than the documentation says, so that one a newer Claude Code finds is not missed.
 * A skill that is one of `kitSkills`, byte for byte and at its place, is marked as the kit's.
 */
export function addSkillFindings(view: InspectView, tally: Sink, kitSkills?: KitSkills): void {
  for (const folder of view.folders) {
    const claude = joined(folder, '.claude');
    const skills = `${claude}/skills`;
    const below = view.below(skills);
    for (const skill of [skills, ...below.folders]) {
      const placed = `.claude/skills${skill.slice(skills.length)}/SKILL.md`;
      addPrompt(view, tally, `${skill}/SKILL.md`, kitSkills?.get(placed));
      addSkillPlugin(view, tally, skill);
    }
    skipLookalikes(view, tally, below.files);
    const commands = view.below(`${claude}/commands`).files.filter((file) => MARKDOWN.test(file));
    for (const file of commands) addPrompt(view, tally, file);
    const agents = view.below(`${claude}/agents`).files.filter((file) => MARKDOWN.test(file));
    for (const file of agents) addAgent(view, tally, file);
    const workflows = view.below(`${claude}/workflows`).files.filter((file) => SCRIPT.test(file));
    for (const file of workflows) addWorkflow(tally, file);
  }
}
