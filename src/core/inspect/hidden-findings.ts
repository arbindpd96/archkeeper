import { hiddenIn } from '../doctor/audit/text-audit.js';
import type { Tally } from './listing.js';
import type { InspectView } from './view.js';

const MEMORY_FILES = ['CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md'];
const TEXT_FOLDERS = ['rules', 'skills', 'commands', 'agents'];

function addHidden(view: InspectView, tally: Pick<Tally, 'add'>, file: string): void {
  const read = view.read(file);
  if (read.kind !== 'text') return;
  const lines = read.text.replace(/^\uFEFF/, '').split('\n');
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

/**
 * Adds each line with hidden characters in the files whose text Claude Code gives to Claude; `configured` are the
 * folders that hold a `.claude`.
 */
export function addHiddenText(
  view: InspectView,
  configured: readonly string[],
  tally: Pick<Tally, 'add'>,
): void {
  const prefixOf = (folder: string): string => (folder === '' ? '' : `${folder}/`);
  for (const folder of view.folders) {
    for (const name of MEMORY_FILES) addHidden(view, tally, prefixOf(folder) + name);
  }
  for (const folder of configured) {
    const claude = `${prefixOf(folder)}.claude`;
    const below = TEXT_FOLDERS.flatMap((name) => view.below(`${claude}/${name}`).files);
    const texts = below.filter((file) => /\.md$/i.test(file));
    for (const file of [`${claude}/CLAUDE.md`, ...texts]) addHidden(view, tally, file);
  }
}
