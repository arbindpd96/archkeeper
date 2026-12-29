import { linesAt } from '../token-places.js';
import { type FrontmatterField, readFrontmatter } from './frontmatter.js';
import { AGENT_KEYS, type KeyRule, type KnownKeys, SKILL_KEYS, UNKNOWN_KEY } from './known-frontmatter.js';
import type { Tally } from './listing.js';
import { shownText } from './shown.js';
import type { InspectView } from './view.js';

type Sink = Pick<Tally, 'add' | 'skip'>;

const MARKDOWN = /\.md$/i;
const SCRIPT = /\.[cm]?[jt]s$/i;
/** A command that Claude Code runs as it loads a skill: `!` and a code span after white space, or a fence with `!`. */
const INJECTED = /(?<!\S)!`([^`]+)`|```!([\s\S]*?)(?:```|$)/g;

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

// The whole file is searched, since Claude Code loads a skill whose frontmatter it cannot read as plain text.
function addInjected(tally: Sink, file: string, text: string): void {
  let line = 1;
  let from = 0;
  for (const match of text.matchAll(INJECTED)) {
    const between = text.slice(from, match.index);
    line += (linesAt(between, [between.length])[0] ?? 1) - 1;
    from = match.index;
    tally.add({
      id: 'injected-command',
      kind: 'runs',
      file,
      line,
      problem: 'a shell command that runs as this skill or command loads',
      why: 'It never asks: it runs wherever a permission rule or `allowed-tools` covers it.',
      fix: 'open the file at this line and read the whole command.',
      text: shownText((match[1] ?? match[2] ?? '').trim()),
      kit: false,
    });
  }
}

function addPrompt(view: InspectView, tally: Sink, file: string): void {
  const read = view.read(file);
  if (read.kind !== 'text') return;
  addFrontmatter(tally, file, read.text, SKILL_KEYS);
  addInjected(tally, file, read.text);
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

function addWorkflow(tally: Sink, file: string): void {
  tally.add({
    id: 'workflow',
    kind: 'runs',
    file,
    line: null,
    problem: 'a saved workflow, a script that starts agents',
    why: 'It is a command of the project, and in some permission modes it starts without asking.',
    fix: 'read the script.',
    kit: false,
  });
}

/**
 * Adds what the skills, commands, agents and saved workflows of every `.claude/` folder would run or allow. Skills are
 * looked for at any depth, deeper than the documentation says, so that one a newer version finds is not missed.
 */
export function addSkillFindings(view: InspectView, tally: Sink): void {
  for (const folder of view.folders) {
    const claude = folder === '' ? '.claude' : `${folder}/.claude`;
    const skills = `${claude}/skills`;
    for (const skill of [skills, ...view.below(skills).folders]) {
      addPrompt(view, tally, `${skill}/SKILL.md`);
      addSkillPlugin(view, tally, skill);
    }
    const commands = view.below(`${claude}/commands`).files.filter((file) => MARKDOWN.test(file));
    for (const file of commands) addPrompt(view, tally, file);
    const agents = view.below(`${claude}/agents`).files.filter((file) => MARKDOWN.test(file));
    for (const file of agents) addAgent(view, tally, file);
    const workflows = view.below(`${claude}/workflows`).files.filter((file) => SCRIPT.test(file));
    for (const file of workflows) addWorkflow(tally, file);
  }
}
