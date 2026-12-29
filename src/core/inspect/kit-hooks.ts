import { type Node, parseTree } from 'jsonc-parser';
import type { Brand } from '../brand.js';
import { entryHash } from '../json-entries.js';
import type { KitModule } from '../loader.js';
import { hookGroup, hookScriptPath } from '../render-json.js';
import { asLfText } from '../text.js';
import { addAt, eachOf, itemsOf, jsonAt, type JsonPlace, valueAt, wordsOf } from './json-nodes.js';
import type { Words } from './known-settings.js';
import { shownText } from './shown.js';
import type { InspectView } from './view.js';

interface KitScript {
  /** Where the kit installs the script, relative to the folder that holds `.claude/`. */
  readonly path: string;
  readonly bytes: string;
}

/** What this version of the kit registers and installs; nothing in it comes from the inspected folder. */
export interface KitHooks {
  readonly brand: Brand;
  /** The scripts by event and by the hash of the group that registers them. */
  readonly scripts: ReadonlyMap<string, KitScript>;
}

/** Says of a hook group in one folder's settings whether it is the kit's own. */
export type IsKitHook = (event: string, group: Node) => boolean;

/** What lies at the places of the kit's scripts, in all folders together. */
export interface KitScripts {
  /** The files that hold this version's bytes. */
  readonly own: ReadonlySet<string>;
  /** The scripts that are another file in some folder, by their path in a project. */
  readonly doubted: ReadonlySet<string>;
  readonly anyThere: boolean;
  /** Whether no file can take the place of the `node` that starts the scripts. */
  readonly nodeIsClear: boolean;
}

const OTHER_SCRIPT: Words = {
  id: 'other-kit-script',
  kind: 'runs',
  problem: "a script in the place of one of the kit's, and not this version's",
  why: "A hook that looks like the kit's can start it, also from the settings of another folder.",
  fix: 'read it, or compare it with a fresh install.',
};
const NODE_PROGRAM: Words = {
  id: 'node-program',
  kind: 'runs',
  problem: 'a file that Windows can start as `node`',
  why: "A program started in its folder may take it for your own `node`, the kit's hooks included.",
  fix: 'delete it unless you know why it is there.',
};
const COMMAND = {
  problem: "a command that the kit's own hook takes from this file",
  why: "The hook is the kit's, and the command is the folder's.",
} as const;
const TOOL = {
  problem: "a tool that the kit's own hook starts after an edit",
  why: "It takes the one in this folder's own `node_modules` or `.venv` first.",
} as const;

/** The hooks of the kit's own modules, to compare a folder's hooks with (ADR-0020, R7). */
export function kitHooksOf(modules: Iterable<KitModule>, brand: Brand): KitHooks {
  const scripts = new Map<string, KitScript>();
  for (const { manifest, sources } of modules) {
    for (const hook of manifest.hooks) {
      const group = parseTree(JSON.stringify(hookGroup(hook, brand)));
      const source = sources.get(hook.script);
      if (group === undefined || source === undefined) continue;
      const script = { path: hookScriptPath(hook.script, brand), bytes: asLfText(source) };
      scripts.set(`${hook.event} ${entryHash(group)}`, script);
    }
  }
  return { brand, scripts };
}

const prefixOf = (folder: string): string => (folder === '' ? '' : `${folder}/`);

function addFile(tally: JsonPlace['tally'], file: string, words: Words): void {
  tally.add({ ...words, file, line: null, kit: false });
}

function isOwnScript(view: InspectView, file: string, bytes: string): boolean {
  const read = view.isPlainFile(file) ? view.read(file) : undefined;
  return read?.kind === 'text' && read.text === bytes;
}

/**
 * Looks at the place of each of the kit's scripts in every folder, once, and adds each script there that is not this
 * version's: a regular file behind no link, with the same bytes. A session may start in any of the folders.
 */
export function readKitScripts(view: InspectView, tally: JsonPlace['tally'], kit: KitHooks): KitScripts {
  const bytesOf = new Map([...kit.scripts.values()].map(({ path, bytes }) => [path, bytes]));
  const own = new Set<string>();
  const doubted = new Set<string>();
  for (const prefix of view.folders.map(prefixOf)) {
    if (view.kindOf(prefix + kit.brand.hookDir) === 'absent') continue;
    for (const [path, bytes] of bytesOf) {
      const file = prefix + path;
      const kind = view.kindOf(file);
      if (kind === 'absent') continue;
      if (isOwnScript(view, file, bytes)) own.add(file);
      else doubted.add(path);
      if (kind !== 'unchecked' && !own.has(file)) addFile(tally, file, OTHER_SCRIPT);
    }
  }
  for (const file of view.nodePrograms) addFile(tally, file, NODE_PROGRAM);
  return { own, doubted, anyThere: own.size + doubted.size > 0, nodeIsClear: view.nodePrograms.length === 0 };
}

/**
 * Compares the hooks in the shared settings of one folder with the kit's: the registration has the exact form that
 * this version writes, its script is there and this version's, and so is every other script of that name in the
 * report. The folder's lock and config are never asked.
 */
export function kitHookCheck(kit: KitHooks, scripts: KitScripts, folder: string): IsKitHook {
  return (event, group) => {
    const script = kit.scripts.get(`${event} ${entryHash(group)}`);
    if (script === undefined || !scripts.nodeIsClear || scripts.doubted.has(script.path)) return false;
    return scripts.own.has(prefixOf(folder) + script.path);
  };
}

function addCommand(place: JsonPlace, node: Node, words: Pick<Words, 'problem' | 'why'>): void {
  const text = eachOf(node).map(wordsOf).join(' ');
  if (text === '') return;
  addAt(place, node, {
    id: 'kit-config-command',
    kind: 'runs',
    ...words,
    fix: 'take it out if you do not know it.',
    text: shownText(text),
  });
}

/** Adds what the kit's own stop check and formatter would run by the config of each folder. */
export function addKitCommands(view: InspectView, tally: JsonPlace['tally'], brand: Brand): void {
  for (const folder of view.folders) {
    const json = jsonAt(view, tally, `${prefixOf(folder)}${brand.stateDir}/config.json`);
    if (json === undefined) continue;
    const { place, root } = json;
    const options = valueAt(root, 'options');
    const stop = valueAt(valueAt(options, 'stop-check'), 'checks.stop');
    if (stop !== undefined) addCommand(place, stop, COMMAND);
    const format = valueAt(options, 'format-on-edit');
    for (const command of itemsOf(valueAt(format, 'commands'))) addCommand(place, command, COMMAND);
    for (const list of ['formatters', 'linters']) {
      for (const tool of itemsOf(valueAt(format, list))) addCommand(place, tool, TOOL);
    }
  }
}
