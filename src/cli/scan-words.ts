import { BRAND } from '../core/brand.js';
import type { ListedFinding } from '../core/inspect/listing.js';

const ALONE = 'run without a window (claude -p)';
const STARTS = `Starts by itself once you trust the folder, and in a ${ALONE} even before.`;
/** How a finding in a hook of the kit's own begins. */
export const OURS = `${BRAND.displayName}'s hook, unchanged.`;
const SENT = 'It can hold a password or a key of yours.';
const NEWER = 'A newer Claude Code may run something through it.';

/** What a finding means, by its id, in a sentence short enough for a list. */
const MEANINGS: Readonly<Record<string, string>> = {
  'hook-command': STARTS,
  'hook-http': STARTS,
  'hook-prompt': STARTS,
  'hook-agent': STARTS,
  'hook-mcp-tool': STARTS,
  'settings-command': STARTS,
  'kit-config-command': `The hook is ${BRAND.displayName}'s, the command is the folder's.`,
  'mcp-local': `A program that runs with all your rights. A ${ALONE} starts it without asking.`,
  'mcp-remote': 'What Claude gives its tools goes to this address.',
  'mcp-headers-command': 'Runs at each connection once you trust the folder.',
  'injected-command': 'Runs when the skill loads, without a question if a rule allows it.',
  'skill-plugin': 'Loads by itself once you trust the folder.',
  workflow: 'Starts agents, in some modes without asking.',
  'plugin-on': 'Can bring programs that run without asking.',
  'plugin-marketplace': 'Is added to yours once you trust the folder.',
  'permission-allow': 'Claude may do this without asking you.',
  'sandbox-setting': 'Can open the sandbox or switch it off.',
  'hook-sends-variable': SENT,
  'mcp-sends-variable': SENT,
  'hidden-text': 'No editor shows them, but Claude reads them.',
  'hook-form': NEWER,
  'hook-type': NEWER,
  'hook-field': NEWER,
  'mcp-form': NEWER,
  'mcp-field': NEWER,
  'unknown-setting': NEWER,
  'unknown-file': NEWER,
  'unknown-frontmatter-key': NEWER,
};

const VARIABLES: Readonly<Partial<Record<ListedFinding['kind'], string>>> = {
  runs: 'Can make programs load other code.',
  sends: 'Your conversation and your passwords may travel this way.',
};

const sentence = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;

/** What a finding says in full: what it is, unless that stands in place of a quote already, and why it matters. */
export function wholeMeaning({
  text,
  problem,
  why,
}: Pick<ListedFinding, 'text' | 'problem' | 'why'>): string {
  return text === null ? why : `${sentence(problem)} ${why}`;
}

/** What a finding means in a short sentence; one without such a sentence says what it is and why in full. */
export function meaningOf(
  finding: Pick<ListedFinding, 'id' | 'kind' | 'kit' | 'text' | 'problem' | 'why'>,
): string {
  if (finding.kit) return `${OURS} It runs this project's own tools.`;
  const short = finding.id === 'env-variable' ? VARIABLES[finding.kind] : MEANINGS[finding.id];
  return short ?? wholeMeaning(finding);
}
