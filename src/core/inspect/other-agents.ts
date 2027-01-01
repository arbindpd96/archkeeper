import type { Tally } from './listing.js';
import type { InspectView } from './view.js';

/** Its documentation at https://docs.grok.com/build named both the `.cursor` and the `.grok` files on `2026-12-29`. */
const CURSOR = 'Cursor, now Grok Build';

/** Files through which another agent runs commands or starts servers, and what each holds (ADR-0020, R6). */
const FILES: readonly (readonly [file: string, holds: string])[] = [
  ['.cursor/hooks.json', `hooks for ${CURSOR}`],
  ['.cursor/mcp.json', `MCP servers for ${CURSOR}`],
  ['.cursor/permissions.json', `commands and MCP tools that need no question in ${CURSOR}`],
  ['.cursor/environment.json', `commands that set up a cloud agent of ${CURSOR}`],
  ['.grok/config.toml', `settings for ${CURSOR}, which can hold MCP servers, plugins and permissions`],
  ['.codex/hooks.json', 'hooks for Codex'],
  ['.codex/config.toml', 'settings for Codex, which can hold hooks and MCP servers'],
  ['.gemini/settings.json', 'settings for Gemini CLI, which can hold hooks and MCP servers'],
  ['.vscode/mcp.json', 'MCP servers for VS Code'],
];
/** Folders whose JSON files are hooks, and whose they are. */
const HOOK_FOLDERS = [
  ['.github/hooks', 'hooks for GitHub Copilot'],
  ['.grok/hooks', `hooks for ${CURSOR}`],
] as const;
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
    for (const [name, holds] of HOOK_FOLDERS) {
      const hooks = view.below(at + name).files.filter((file) => /\.json$/i.test(file));
      for (const file of hooks) addNote(tally, file, holds);
    }
    addPlugin(view, tally, at + PLUGIN);
  }
}
