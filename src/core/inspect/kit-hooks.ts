import { type Node, parseTree } from 'jsonc-parser';
import type { Brand } from '../brand.js';
import { entryHash } from '../json-entries.js';
import type { KitModule } from '../loader.js';
import { hookGroup, hookScriptPath } from '../render-json.js';
import { asLfText } from '../text.js';
import { addAt, itemsOf, jsonAt, type JsonPlace, valueAt, wordsOf } from './json-nodes.js';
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

/**
 * Compares the hooks of one folder with the kit's: the registration has the exact form that this version writes, and
 * its script, a regular file behind no link, holds the bytes of this version. The folder's lock and config are never
 * asked. Each script is read once, however often it is registered.
 */
export function kitHookCheck(view: InspectView, kit: KitHooks, prefix: string): IsKitHook {
  const known = new Map<KitScript, boolean>();
  return (event, group) => {
    const script = kit.scripts.get(`${event} ${entryHash(group)}`);
    if (script === undefined) return false;
    const before = known.get(script);
    if (before !== undefined) return before;
    const file = prefix + script.path;
    const read = view.isPlainFile(file) ? view.read(file) : undefined;
    const same = read?.kind === 'text' && read.text === script.bytes;
    known.set(script, same);
    return same;
  };
}

function addCommand(place: JsonPlace, node: Node): void {
  const words = itemsOf(node).map(wordsOf).join(' ');
  if (words === '') return;
  addAt(place, node, {
    id: 'kit-config-command',
    kind: 'runs',
    problem: "a command that the kit's own hook takes from this file",
    why: "The hook is the kit's, and the command is the folder's.",
    fix: 'take the command out if you do not know it.',
    text: shownText(words),
  });
}

/** Adds the commands that the kit's own stop check and formatter would take from the folder's config. */
export function addKitCommands(
  view: InspectView,
  tally: JsonPlace['tally'],
  brand: Brand,
  prefix: string,
): void {
  const json = jsonAt(view, tally, `${prefix}${brand.stateDir}/config.json`);
  if (json === undefined) return;
  const { place, root } = json;
  const options = valueAt(root, 'options');
  const stop = valueAt(valueAt(options, 'stop-check'), 'checks.stop');
  if (stop !== undefined) addCommand(place, stop);
  for (const command of itemsOf(valueAt(valueAt(options, 'format-on-edit'), 'commands'))) {
    addCommand(place, command);
  }
}
