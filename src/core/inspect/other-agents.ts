import type { CodingAgent } from '../agents.js';
import type { Tally } from './listing.js';
import type { InspectView } from './view.js';

type Kind = CodingAgent['runs'][number]['holds'];

/** What a file of each kind holds for a program. Only the kind comes from an agent's file, never these words. */
const SENTENCES: Readonly<Record<Kind, (program: string) => string>> = {
  hooks: (program) => `hooks for ${program}`,
  'hook folder': (program) => `hooks for ${program}`,
  servers: (program) => `MCP servers for ${program}`,
  settings: (program) => `settings for ${program}, which can hold hooks and MCP servers`,
  'server settings': (program) =>
    `settings for ${program}, which can hold MCP servers, plugins and permissions`,
  permissions: (program) => `commands and MCP tools that need no question in ${program}`,
  'cloud setup': (program) => `commands that set up a cloud agent of ${program}`,
};
const PLUGIN = '.claude-plugin';
const IN_SKILLS = /(?:^|\/)\.claude\/skills\//;

type Sink = Pick<Tally, 'add'>;

/** The folders in which the agents keep files that run something, such as `.codex`. */
export function agentFolders(agents: readonly CodingAgent[]): string[] {
  return agents.flatMap(({ runs }) => runs.map(({ path }) => path.split('/')[0] ?? path));
}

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

// The files at one place: a folder of hooks holds them as JSON files, any other kind is the file itself.
function filesAt(view: InspectView, place: string, kind: Kind): readonly string[] {
  if (kind === 'hook folder') return view.below(place).files.filter((file) => /\.json$/i.test(file));
  return view.kindOf(place) === 'file' ? [place] : [];
}

/**
 * Names the files through which another agent runs commands or starts servers (ADR-0020, R6), in every folder,
 * and the plugins that nothing loads by itself. It opens none.
 */
export function addOtherAgents(view: InspectView, tally: Sink, agents: readonly CodingAgent[]): void {
  const places = agents.flatMap(({ name, runs }) =>
    runs.map(({ path, holds, program = name }) => ({ path, holds, program })),
  );
  for (const folder of view.folders) {
    const at = folder === '' ? '' : `${folder}/`;
    for (const { path, holds, program } of places) {
      for (const file of filesAt(view, at + path, holds)) addNote(tally, file, SENTENCES[holds](program));
    }
    addPlugin(view, tally, at + PLUGIN);
  }
}
