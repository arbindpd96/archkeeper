import { type Node, parseTree } from 'jsonc-parser';
import type { Brand } from '../brand.js';
import { entryHash } from '../json-entries.js';
import type { KitModule } from '../loader.js';
import { hookGroup, hookScriptPath } from '../render-json.js';
import { eachOf, itemsOf, valueAt, wordsOf } from '../json-nodes.js';
import { asLfText } from '../text.js';
import { addAt, jsonAt, type JsonPlace } from './json-places.js';
import type { Words } from './known-settings.js';
import { shownText } from '../shown.js';
import type { InspectView } from './view.js';

interface KitScript {
  /** Where the kit installs the script, relative to the folder that holds `.claude/`. */
  readonly path: string;
  readonly bytes: string;
  readonly size: number;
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
  why: "Another version of the kit writes others. A hook that looks like the kit's can start them, from any folder.",
  fix: 'read them, or compare them with a fresh install.',
};
const NODE_PROGRAM: Words = {
  id: 'node-program',
  kind: 'runs',
  problem: 'a file that Windows can start as `node`',
  why: "An npm package can bring one. Programs started in its folder, the kit's hooks too, may use it as `node`.",
  fix: 'find out which package it belongs to, and delete it if there is none.',
};
const COMMAND = {
  problem: "a command that the kit's own hook takes from this file",
  why: "The hook is the kit's, and the command is the folder's.",
} as const;
const TOOL = {
  problem: "a tool that the kit's own hook starts after an edit",
  why: "It takes the one in this folder's own `node_modules` or `.venv` first.",
} as const;

// A guard has two forms, plain and with `onFailure: "block"` (ADR-0023). Both count, since the config is never asked.
function groupsOf(hook: KitModule['manifest']['hooks'][number], brand: Brand, guards: Set<string>): Node[] {
  const groups = [hookGroup(hook, brand, new Set())];
  if (guards.has(hook.script)) groups.push(hookGroup(hook, brand, guards));
  return groups.flatMap((group) => parseTree(JSON.stringify(group)) ?? []);
}

/** The hooks of the kit's own modules, to compare a folder's hooks with (ADR-0020, R7). */
export function kitHooksOf(modules: Iterable<KitModule>, brand: Brand): KitHooks {
  const kits = [...modules];
  const guards = new Set<string>(kits.flatMap(({ manifest }) => manifest.failClosed?.hooks ?? []));
  const scripts = new Map<string, KitScript>();
  for (const { manifest, sources } of kits) {
    for (const hook of manifest.hooks) {
      const source = sources.get(hook.script);
      if (source === undefined) continue;
      const bytes = asLfText(source);
      const size = new TextEncoder().encode(bytes).length;
      const script = { path: hookScriptPath(hook.script, brand), bytes, size };
      for (const group of groupsOf(hook, brand, guards)) {
        scripts.set(`${hook.event} ${entryHash(group)}`, script);
      }
    }
  }
  return { brand, scripts };
}

const prefixOf = (folder: string): string => (folder === '' ? '' : `${folder}/`);

function addFile(tally: JsonPlace['tally'], file: string, words: Words): void {
  tally.add({ ...words, file, line: null, kit: false });
}

// A file of another size is another file, and is not opened.
function isOwnScript(view: InspectView, file: string, { bytes, size }: KitScript): boolean {
  const read = view.isPlainFile(file, size) ? view.read(file) : undefined;
  return read?.kind === 'text' && read.text === bytes;
}

// Every script of another version of the kit differs, so more than one in a folder are one finding.
function addOtherScripts(tally: JsonPlace['tally'], folder: string, files: readonly string[]): void {
  const [file] = files;
  if (file === undefined) return;
  const problem = `${String(files.length)} scripts in the place of the kit's, and not this version's`;
  if (files.length === 1) addFile(tally, file, OTHER_SCRIPT);
  else addFile(tally, folder, { ...OTHER_SCRIPT, problem });
}

/**
 * Looks at the place of each of the kit's scripts in every folder, once, and adds those there that are not this
 * version's: a regular file behind no link, with the same bytes. A session may start in any of the folders.
 */
export function readKitScripts(view: InspectView, tally: JsonPlace['tally'], kit: KitHooks): KitScripts {
  const byPath = new Map([...kit.scripts.values()].map((script) => [script.path, script]));
  const own = new Set<string>();
  const doubted = new Set<string>();
  for (const prefix of view.folders.map(prefixOf)) {
    const folder = prefix + kit.brand.hookDir;
    if (view.kindOf(folder) === 'absent') continue;
    const others: string[] = [];
    for (const [path, script] of byPath) {
      const file = prefix + path;
      const kind = view.kindOf(file);
      if (kind === 'absent') continue;
      if (isOwnScript(view, file, script)) own.add(file);
      else doubted.add(path);
      if (kind !== 'unchecked' && !own.has(file)) others.push(file);
    }
    addOtherScripts(tally, folder, others);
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
