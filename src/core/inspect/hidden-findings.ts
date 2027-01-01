import { hiddenIn } from '../doctor/audit/text-audit.js';
import { withoutBom } from '../text.js';
import type { Tally } from './listing.js';
import type { InspectView } from './view.js';

const MEMORY_FILES = ['CLAUDE.md', 'CLAUDE.local.md', '.claude/CLAUDE.md', '.claude/loop.md', 'AGENTS.md'];
const TEXT_FOLDERS = [
  'rules',
  'skills',
  'commands',
  'agents',
  'output-styles',
  'agent-memory',
  'agent-memory-local',
];

function addHidden(view: InspectView, tally: Pick<Tally, 'add'>, file: string): void {
  const read = view.read(file);
  if (read.kind !== 'text') return;
  const lines = withoutBom(read.text).split('\n');
  for (const [index, line] of lines.entries()) {
    const names = hiddenIn(line);
    if (names.length === 0) continue;
    tally.add({
      id: 'hidden-text',
      kind: 'note',
      file,
      line: index + 1,
      problem: `characters that no editor shows: ${names.join(', ')}`,
      why: 'Claude reads them, so they can carry instructions that you never see.',
      fix: 'type the line again by hand, or delete it.',
      kit: false,
    });
  }
}

/** Adds each line with hidden characters in the files whose text Claude Code gives to Claude. */
export function addHiddenText(view: InspectView, tally: Pick<Tally, 'add'>): void {
  for (const folder of view.folders) {
    const prefix = folder === '' ? '' : `${folder}/`;
    const below = TEXT_FOLDERS.flatMap((name) => view.below(`${prefix}.claude/${name}`).files);
    const texts = below.filter((file) => /\.md$/i.test(file));
    for (const file of [...MEMORY_FILES.map((name) => prefix + name), ...texts]) addHidden(view, tally, file);
  }
}
