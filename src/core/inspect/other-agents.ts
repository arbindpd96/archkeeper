import type { Tally } from './listing.js';
import type { InspectView } from './view.js';

/** Files through which another agent runs commands or starts servers, and what each holds (ADR-0020, R6). */
const FILES: readonly (readonly [file: string, holds: string])[] = [
  ['.cursor/hooks.json', 'hooks for Cursor'],
  ['.cursor/mcp.json', 'MCP servers for Cursor'],
  ['.codex/hooks.json', 'hooks for Codex'],
  ['.codex/config.toml', 'settings for Codex, which can hold hooks and MCP servers'],
  ['.gemini/settings.json', 'settings for Gemini CLI, which can hold hooks and MCP servers'],
  ['.vscode/mcp.json', 'MCP servers for VS Code'],
];
const COPILOT_HOOKS = '.github/hooks';
const PLUGIN = '.claude-plugin';
const IN_SKILLS = /(?:^|\/)\.claude\/skills\//;

type Sink = Pick<Tally, 'add'>;

function addNote(tally: Sink, file: string, holds: string): void {
  tally.add({
    id: 'other-agent-file',
    kind: 'note',
    file,
    line: null,
    problem: `${holds}; named here, not read`,
    why: 'That program may run what the file says.',
    fix: 'read it before you open the folder with that program.',
    kit: false,
  });
}

// A plugin in a skill folder loads by itself, and is a finding of the skills.
function addPlugin(view: InspectView, tally: Sink, file: string): void {
  if (view.kindOf(file) !== 'folder') return;
  if (IN_SKILLS.test(file) && view.kindOf(`${file}/plugin.json`) === 'file') return;
  tally.add({
    id: 'plugin-folder',
    kind: 'note',
    file,
    line: null,
    problem: 'a plugin or a list of plugins; named here, not read',
    why: 'Once it is installed, its hooks and servers run in every project it is on for.',
    fix: 'read its files before you install it.',
    kit: false,
  });
}

/** Names the files of other agents, and the plugins that nothing loads by itself, in every folder. It opens none. */
export function addOtherAgents(view: InspectView, tally: Sink): void {
  for (const folder of view.folders) {
    const at = folder === '' ? '' : `${folder}/`;
    for (const [name, holds] of FILES) {
      if (view.kindOf(at + name) === 'file') addNote(tally, at + name, holds);
    }
    const hooks = view.below(at + COPILOT_HOOKS).files.filter((file) => /\.json$/i.test(file));
    for (const file of hooks) addNote(tally, file, 'hooks for GitHub Copilot');
    addPlugin(view, tally, at + PLUGIN);
  }
}
