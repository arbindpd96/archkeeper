import { BRAND } from '../../../core/brand.js';
import { SLASH } from '../../../core/slash-names.js';
import { escapeUnprintable, escapeUnprintableKeepingLines, toLf } from '../../../core/text.js';
import { additionalContext, type Answer, type HookInput, noAnswer, stringField, TRUNCATED } from '../io.js';
import type { HookContext, HookModule, Sample } from '../launch.js';
import { configFile, configPreset, readModuleOptions } from '../options.js';
import { skillCommand } from '../skill-command.js';
import { readProjectFile, slashed } from '../../../system/project.js';
import { prepareLocalState, readState, writeState } from '../state.js';
import { activeFeature, confirmFirst, type FeatureMemory, POINTER_FILE } from './active-feature.js';
import { checkedOut } from './checked-out.js';
import { firstSessionLines } from './first-session.js';
import { lastItems, readableMarkdown, sections, sectionText } from './markdown.js';
import { readSnapshot, type Snapshot, SNAPSHOT_FILE } from './snapshot.js';
import { type JudgedFile, mapCommand, staleLine } from './stale.js';
import { OVERVIEW_PRESETS, SESSION_START_CAPS } from './start-caps.js';

type Preset = keyof typeof SESSION_START_CAPS;

const FALLBACK_PRESET: Preset = 'small';
const LABEL = `${BRAND.displayName} feature memory:`;
const DECISIONS_SHOWN = 5;
const KNOWN_SECTIONS = ['next step', 'goal', 'decisions', 'done'];
const BLANK_LINES = /\n\s*\n/g;
// The template's `- ...` and `- <what failed and why>`.
const PLACEHOLDER = /^(?:- )?(?:\.{3}|<[^<>]*>)$/;
const SNAPSHOT_LINES = 20;
const NAMES_SHOWN = 5;
const ARCHITECTURE = 'docs/architecture.md';
// A drawing costs Claude more than it tells. One that never ends goes on to the end of the text, as Markdown has it.
const DRAWING = /^ {0,3}(```|~~~)[`~]*[ \t]*mermaid\b[\s\S]*?(?:^ {0,3}\1[`~]*[ \t]*$|$(?![\s\S]))\n*/gm;
// A table of at least two folders under the head setup writes, where no row but the one of more folders follows.
const NO_PURPOSES = /^\| Path +\| Purpose[ |\n-]+(?:\| `[^`\n]*`[ |]+\n){2,}(?!\| [^…])/m;
/** An empty file that says that Claude was told to offer the map's command. */
const MAP_OFFERED = 'map-offered';
const MAX_DOC_BYTES = 1_000_000;
const FOUND_BY = {
  pointer: '',
  branch: ', whose notes name this branch',
  scan: ', the only feature in progress',
};

// Found by its status alone, a memory may be a teammate's committed one. Names go through the one-line escape, so
// none can start a line, and with it a heading, of its own.
function memoryHeader(memory: FeatureMemory, read: string): string {
  const where = `${escapeUnprintable(memory.file)}${FOUND_BY[memory.foundBy]}`;
  return `${LABEL} the active feature is ${escapeUnprintable(memory.name)} (${where}). ${read} ${confirmFirst('acting on its Next step')}`;
}

// Such as `a, b and c`, or `a, b, c, d, e and 2 more`.
function listed(names: readonly string[]): string {
  const more = names.length - NAMES_SHOWN;
  const shown = names.slice(0, NAMES_SHOWN).map(escapeUnprintable);
  const last = more > 0 ? `${String(more)} more` : (shown.pop() ?? '');
  return shown.length === 0 ? last : `${shown.join(', ')} and ${last}`;
}

function othersLine(names: readonly string[], [branch = '', another]: readonly string[]): string {
  const [are, their, them] = names.length === 1 ? ['is', 'its', 'it'] : ['are', 'their', 'them'];
  const where = another === undefined ? `\`${escapeUnprintable(branch)}\`` : 'other branches';
  return ` on this branch. ${listed(names)} ${are}, on ${where}: leave ${their} notes alone unless the user asks for ${them}`;
}

function noFeatureLine(inProgress: readonly string[], elsewhere: readonly string[], start: string): string {
  if (inProgress.length === 0 || elsewhere.length > 0) {
    const others = elsewhere.length === 0 ? '' : othersLine(inProgress, elsewhere);
    return `${LABEL} No feature is in progress${others}. Do what the user asks. If the work will clearly take more than one session, offer \`${start} <name>\` once, after your answer.`;
  }
  return `${LABEL} several features say Status: in progress (${listed(inProgress)}). If the user's first message fits one, say which one you take and go on; otherwise ask once.`;
}

function sectionOrNone(markdown: string, title: string): string {
  const text = sectionText(markdown, title);
  return text === undefined || text === '' ? '(none recorded)' : text;
}

function decisionsSection(markdown: string): string[] {
  const text = sectionText(markdown, 'Decisions');
  if (text === undefined || text === '') return [];
  const { items, total } = lastItems(text, DECISIONS_SHOWN);
  if (items.length === 0) return [`## Decisions (never undo without asking)\n${text}`];
  const which = total > items.length ? `the last ${String(items.length)} of ${String(total)}, ` : '';
  return [`## Decisions (${which}never undo without asking)\n${items.join('\n')}`];
}

function memorySections(memory: FeatureMemory): string[] {
  const markdown = readableMarkdown(memory.text);
  return [
    `## Next step\n${sectionOrNone(markdown, 'Next step')}`,
    `## Goal\n${sectionOrNone(markdown, 'Goal')}`,
    ...decisionsSection(markdown),
  ];
}

// Next step and Goal are shown whole, and what is done binds nobody. Any other section may hold what Claude must know,
// such as what failed before, unless only the template's placeholders are in it.
function leavesOutWhatBinds(memory: FeatureMemory): boolean {
  const seen = new Set<string>();
  return sections(readableMarkdown(memory.text)).some(({ title, text }) => {
    const known = KNOWN_SECTIONS.find((name) => title.startsWith(name));
    if (known === undefined || seen.has(known)) {
      return text.split('\n').some((line) => line.trim() !== '' && !PLACEHOLDER.test(line));
    }
    seen.add(known);
    const { items } = lastItems(text, DECISIONS_SHOWN);
    return known === 'decisions' && items.length > 0 && items.join('\n') !== text.replace(BLANK_LINES, '\n');
  });
}

const fits = (text: string, cap: number): boolean => escapeUnprintableKeepingLines(text).length <= cap;

// Notes that lack something are to be read in their file. Claude has the others already, so a second read costs twice.
// The greeting of a first session gives way where the notes would not fit whole beside it.
function notesText(
  memory: FeatureMemory,
  first: readonly string[],
  alert: readonly string[],
  cap: number,
): string {
  const shown = [...first, ...alert, ...memorySections(memory)];
  const withRead = (read: string): string => [memoryHeader(memory, read), ...shown].join('\n\n');
  const notes = withRead('The rest of that file can wait until you need it.');
  const isCut = !fits(`${notes}${TRUNCATED}`, cap);
  if (isCut && first.length > 0) return notesText(memory, [], alert, cap);
  return isCut || leavesOutWhatBinds(memory) ? withRead('Read that file fully before changing code.') : notes;
}

// The summary and the line saying how many more there are count toward the limit. Each field is escaped, since a file
// name, and so a status line, can hold a line break.
function snapshotLines(snapshot: Snapshot): string[] {
  const saved = `Saved ${escapeUnprintable(snapshot.savedAt)}`;
  if (snapshot.status === null) return [`${saved}; git could not say the branch or the status.`];
  const branch = snapshot.branch === null ? 'no branch' : `branch ${escapeUnprintable(snapshot.branch)}`;
  const total = snapshot.status.length + snapshot.more;
  if (total === 0) return [`${saved} on ${branch}, with nothing uncommitted.`];
  const shown = snapshot.status.slice(0, total < SNAPSHOT_LINES ? undefined : SNAPSHOT_LINES - 2);
  const rest = total - shown.length;
  const summary = `${saved} on ${branch}, with ${String(total)} uncommitted path${total === 1 ? '' : 's'} (git status --short):`;
  return [summary, ...shown.map(escapeUnprintable), ...(rest > 0 ? [`… and ${String(rest)} more`] : [])];
}

function snapshotSection(snapshot: Snapshot | undefined): string[] {
  if (snapshot === undefined) return [];
  return [`## Before compaction (${SNAPSHOT_FILE})\n${snapshotLines(snapshot).join('\n')}`];
}

function architectureMap(projectDir: string, preset: Preset): JudgedFile | undefined {
  if (!OVERVIEW_PRESETS.includes(preset)) return undefined;
  const read = readProjectFile(projectDir, ARCHITECTURE, MAX_DOC_BYTES);
  return 'text' in read ? { file: ARCHITECTURE, text: toLf(read.text) } : undefined;
}

// Once on each computer, since a person may want none. Where that cannot be noted it is never said, not each time.
// Nor in a second worktree: who starts each session in a new one would hear it each time.
function emptyMapLine(projectDir: string, map: JudgedFile | undefined): string[] {
  const command = NO_PURPOSES.test(map?.text ?? '') && mapCommand(projectDir);
  if (!command || checkedOut(projectDir).isSecond) return [];
  if (readState(projectDir, MAP_OFFERED) !== null) return [];
  if (!writeState(projectDir, MAP_OFFERED, '').written) return [];
  return [`${ARCHITECTURE} has no purposes yet: offer ${command} to fill them.`];
}

// Whole, or one line that says where it is: half an overview can mislead. Neither where there is no room for it.
function withOverview(said: string, map: JudgedFile | undefined, cap: number): string {
  const overview = sectionText(readableMarkdown(map?.text ?? ''), 'Overview') ?? '';
  if (overview === '') return said;
  const shown = overview.replace(DRAWING, '').trim();
  const whole = `${said}\n\n## Architecture overview (${ARCHITECTURE})\n${shown}`;
  if (shown !== '' && fits(whole, cap)) return whole;
  const where = `${said}\n\n${ARCHITECTURE} has an overview of the project: read it when the task needs it.`;
  return fits(where, cap) ? where : said;
}

// In priority order, so the cut at the cap drops the least important content first (ADR-0015). The stale alert comes
// before the Next step it may question, and not after compaction, since the session has had it. A greeting comes alone,
// and the offer at the next start.
function contextText(projectDir: string, compact: boolean, preset: Preset, first: readonly string[]): string {
  const found = activeFeature(projectDir);
  const memory = 'memory' in found ? found.memory : undefined;
  const map = architectureMap(projectDir, preset);
  const alert =
    !compact && wantsAlerts(projectDir)
      ? [
          staleLine(projectDir, map, memory) ?? [],
          first.length > 0 ? [] : emptyMapLine(projectDir, map),
        ].flat()
      : [];
  const snapshot = compact ? snapshotSection(readSnapshot(projectDir, Date.now())) : [];
  if (!('memory' in found)) {
    const line = noFeatureLine(
      found.inProgress,
      found.elsewhere ?? [],
      skillCommand(projectDir, SLASH.start),
    );
    return [line, ...first, ...alert, ...snapshot].join('\n\n');
  }
  const cap = SESSION_START_CAPS[preset];
  const notes = notesText(found.memory, first, alert, cap);
  return withOverview([notes, ...snapshot].join('\n\n'), map, cap);
}

const isPreset = (name: string | undefined): name is Preset =>
  name !== undefined && Object.hasOwn(SESSION_START_CAPS, name);

function presetOf(projectDir: string): Preset {
  const preset = configPreset(projectDir);
  return isPreset(preset) ? preset : FALLBACK_PRESET;
}

// On unless the config says false; update and doctor report a value of the wrong type.
function wantsAlerts(projectDir: string): boolean {
  const read = readModuleOptions(projectDir, 'feature-memory');
  return !('values' in read) || read.values.staleAlerts !== false;
}

// The source field is unverified (reference §12): anything but `compact` starts a session as `startup` does.
// After a subagent's compaction it runs in the subagent, which has a task of its own and nobody to ask.
function answer(input: HookInput, context: HookContext): Answer {
  if (stringField(input.payload, 'agent_id') !== undefined) return noAnswer();
  const preset = presetOf(context.projectDir);
  const compact = stringField(input.payload, 'source') === 'compact';
  const prepared = prepareLocalState(context.projectDir);
  const isFirst = prepared.written && prepared.isNew && !compact;
  const first = isFirst ? firstSessionLines(context.projectDir, process.env) : [];
  const text = escapeUnprintableKeepingLines(contextText(context.projectDir, compact, preset, first));
  const answered = additionalContext('SessionStart', text, SESSION_START_CAPS[preset]);
  return prepared.written ? answered : { ...answered, note: `session-start: ${slashed(prepared.problem)}` };
}

const SAMPLE_MEMORY = `# Feature: self-test

Status: in progress

## Goal

Know it.

## Decisions

- 2026-10-17: Use a temp folder.

## Next step

Run the self-test.
`;
const MEMORY_FILES = { [POINTER_FILE]: 'self-test\n', 'docs/features/self-test/MEMORY.md': SAMPLE_MEMORY };
// Taken as the hook loads, so the sample's snapshot is as recent as one saved just before compaction.
const SNAPSHOT = { savedAt: new Date().toISOString(), branch: 'main', status: [' M src/a.ts'], more: 0 };

const SAMPLES: readonly Sample[] = [
  { name: 'no active feature', payload: { source: 'startup' }, expect: 'context' },
  {
    name: 'a resumed session',
    payload: { source: 'resume' },
    expect: 'context',
    files: MEMORY_FILES,
  },
  {
    name: 'after compaction',
    payload: { source: 'compact' },
    expect: 'context',
    files: { ...MEMORY_FILES, [SNAPSHOT_FILE]: JSON.stringify(SNAPSHOT) },
  },
  {
    name: 'a map without git',
    payload: { source: 'startup' },
    expect: 'context',
    files: { ...MEMORY_FILES, [configFile()]: '{"preset":"full"}', [ARCHITECTURE]: '`src/gone/`\n' },
  },
];

/**
 * session-start: gives Claude the active feature's memory, or says what to do when none or several are in progress.
 * It also creates `<state dir>/local/`, so that what a skill writes there is ignored by git.
 */
export const sessionStart: HookModule = { answer, samples: SAMPLES };
