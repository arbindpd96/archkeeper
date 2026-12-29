import type { InspectFinding } from './finding.js';
import type { Tally } from './listing.js';
import { shownText } from './shown.js';
import type { InspectView } from './view.js';

type Words = Pick<InspectFinding, 'id' | 'kind' | 'problem' | 'why' | 'fix'>;

const LAUNCH: Words = {
  id: 'launch-programs',
  kind: 'runs',
  problem: 'programs that the desktop app can start; named here, not read',
  why: 'Nothing in its documentation says that they start by themselves, or that they do not.',
  fix: 'read each program it names.',
};
const SCHEDULED: Words = {
  id: 'scheduled-prompts',
  kind: 'runs',
  problem: 'prompts saved for later; named here, not read',
  why: 'Nothing in its documentation says whether a new session picks them up.',
  fix: 'read each prompt, or delete the file.',
};
const TEXT: Words = {
  id: 'text-for-claude',
  kind: 'note',
  problem: 'text that can be given to Claude; named here, not read',
  why: 'It can hold instructions.',
  fix: 'read it.',
};
const UNKNOWN: Words = {
  id: 'unknown-file',
  kind: 'unknown',
  problem: 'something in `.claude/` that this version does not know',
  why: 'A newer Claude Code may run something through it.',
  fix: "look it up in Claude Code's documentation.",
};

/** The names in `.claude/` as Claude Code's documentation had them on 2026-12-29; null for one that others read. */
const NAMES: ReadonlyMap<string, Words | null> = new Map<string, Words | null>([
  ...'settings.json settings.local.json skills commands agents workflows rules hooks worktrees CLAUDE.md .gitignore'
    .split(' ')
    .map((name) => [name, null] as const),
  ['launch.json', LAUNCH],
  ['scheduled_tasks.json', SCHEDULED],
  ['loop.md', TEXT],
  ['output-styles', TEXT],
  ['agent-memory', TEXT],
  ['agent-memory-local', TEXT],
]);

/** Adds what else lies directly in every `.claude/`, so that a name which only a newer version knows is not missed. */
export function addClaudeFolders(view: InspectView, tally: Pick<Tally, 'add'>): void {
  for (const folder of view.folders) {
    const claude = folder === '' ? '.claude' : `${folder}/.claude`;
    const { files, folders } = view.below(claude, true);
    for (const file of [...files, ...folders]) {
      const name = file.slice(claude.length + 1);
      const words = NAMES.get(name);
      if (words === null) continue;
      const text = words === undefined ? { text: shownText(name) } : {};
      tally.add({ ...(words ?? UNKNOWN), ...text, file, line: null, kit: false });
    }
  }
}
