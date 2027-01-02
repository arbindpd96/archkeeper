import type { Node } from 'jsonc-parser';
import { entriesOf, itemsOf, type JsonEntry, valueAt, wordsOf } from '../json-nodes.js';
import { addHooks } from './hook-findings.js';
import { addAt, commandIn, jsonAt, type JsonPlace } from './json-places.js';
import { addKitCommands, type IsKitHook, kitHookCheck, type KitHooks, readKitScripts } from './kit-hooks.js';
import {
  type KnownSettings,
  PERMISSION_KEYS,
  SETTING_KEYS,
  type SettingRule,
  UNKNOWN_SETTING,
  variableKind,
} from './known-settings.js';
import { joined } from '../paths.js';
import { shownText, shownUrl } from '../shown.js';
import type { InspectView } from './view.js';

const SHARED_SETTINGS = '.claude/settings.json';
const PERSONAL_SETTINGS = '.claude/settings.local.json';

const VARIABLE_WORDS = {
  runs: {
    problem: 'an environment variable that can choose a program or make one load code',
    why: "In the settings it counts for every hook too, the kit's own included.",
  },
  sends: {
    problem:
      'an environment variable that can send traffic elsewhere or through another account, or change whom it trusts',
    why: 'Your conversation and your credentials may travel that way.',
  },
  note: {
    problem: 'an environment variable',
    why: 'What it does depends on the programs that read it.',
  },
} as const;

function addSetting(place: JsonPlace, { name, value }: JsonEntry, rule: SettingRule): void {
  const { each, quiet, ...words } = rule;
  if (each && value.type === 'array') {
    for (const item of itemsOf(value)) addAt(place, item, { ...words, text: shownText(wordsOf(item)) });
    return;
  }
  if (quiet?.has(value.value) === true) return;
  const command = value.type === 'object' ? commandIn(value).text : '';
  addAt(place, name, { ...words, text: shownText(command === '' ? wordsOf(value) : command) });
}

function addKnown(place: JsonPlace, entry: JsonEntry, known: KnownSettings): void {
  const rule = known.get(entry.key);
  if (rule === undefined) addAt(place, entry.name, { ...UNKNOWN_SETTING, text: shownText(entry.key) });
  else if (rule !== null) addSetting(place, entry, rule);
}

/** Adds each variable of an `env` block by its name; of a value, only the host of an address is ever shown. */
export function addVariables(place: JsonPlace, env: Node | undefined): void {
  for (const { key, name, value } of entriesOf(env)) {
    const kind = variableKind(key);
    const shown = shownText(key, 80);
    const address = wordsOf(value);
    const host = kind === 'sends' && address.includes('://') ? shownUrl(address, 110) : undefined;
    addAt(place, name, {
      id: 'env-variable',
      kind,
      ...VARIABLE_WORDS[kind],
      fix: 'open the file and read its value.',
      text: host === undefined ? shown : { text: `${shown.text}: ${host.text}`, cut: shown.cut + host.cut },
    });
  }
}

function addSandbox(place: JsonPlace, sandbox: Node, above = ''): void {
  for (const { key, name, value } of entriesOf(sandbox)) {
    if (value.type === 'object' && above === '') {
      addSandbox(place, value, `${key}.`);
      continue;
    }
    addAt(place, name, {
      id: 'sandbox-setting',
      kind: 'allows',
      problem: 'a change to the sandbox that commands run in',
      why: 'Some of these switch it off or open it.',
      fix: 'take it out, and decide in your own settings.',
      text: shownText(`${above}${key}: ${wordsOf(value)}`),
    });
  }
}

function headerCommands(node: Node): Node[] {
  const own = entriesOf(node);
  const below = [...own.map(({ value }) => value), ...itemsOf(node)].flatMap(headerCommands);
  return [...own.filter(({ key }) => key === 'headersHelper').map(({ value }) => value), ...below];
}

function addMarketplaces(place: JsonPlace, marketplaces: Node): void {
  for (const { key, name, value } of entriesOf(marketplaces)) {
    const source = valueAt(value, 'source');
    const from = ['repo', 'url', 'path'].map((one) => wordsOf(valueAt(source, one)));
    addAt(place, name, {
      id: 'plugin-marketplace',
      kind: 'runs',
      problem: 'a list of plugins that Claude Code adds to yours',
      why: 'It counts once you trust the folder, and its plugins can hold hooks and servers.',
      fix: 'take it out unless you know who keeps the list.',
      text: shownText([key, ...from].filter((one) => one !== '').join(' ')),
    });
    for (const command of headerCommands(value)) {
      addAt(place, command, {
        id: 'marketplace-command',
        kind: 'runs',
        problem: 'a command that prints headers for fetching plugins',
        why: 'It can run before a fetch once you trust the folder.',
        fix: 'read the command and what it starts.',
        text: shownText(wordsOf(command)),
      });
    }
  }
}

const PLUGIN_ON = {
  id: 'plugin-on',
  kind: 'runs',
  problem: 'a plugin that is switched on here',
  why: 'A plugin can hold hooks, servers and commands that run without asking.',
  fix: 'take it out unless you know the plugin.',
} as const;
const PLUGIN_OFF = {
  id: 'plugin-off',
  kind: 'note',
  problem: 'a plugin that is switched off here',
  why: 'It counts before your own settings, so a plugin that guards you may be missing.',
  fix: 'take it out if you use the plugin.',
} as const;

function addPlugins(place: JsonPlace, plugins: Node): void {
  for (const { key, name, value } of entriesOf(plugins)) {
    addAt(place, name, { ...(value.value === false ? PLUGIN_OFF : PLUGIN_ON), text: shownText(key) });
  }
}

function addPermissions(place: JsonPlace, permissions: Node): void {
  for (const entry of entriesOf(permissions)) addKnown(place, entry, PERMISSION_KEYS);
}

/** The keys whose value is more than one setting. */
const READERS: ReadonlyMap<string, (place: JsonPlace, value: Node) => void> = new Map([
  ['env', addVariables],
  ['permissions', addPermissions],
  ['sandbox', addSandbox],
  ['extraKnownMarketplaces', addMarketplaces],
  ['additionalMarketplaces', addMarketplaces],
  ['enabledPlugins', addPlugins],
]);

function addEntry(place: JsonPlace, entry: JsonEntry): void {
  const reader = READERS.get(entry.key);
  if (reader === undefined) addKnown(place, entry, SETTING_KEYS);
  else if (entry.value.type === 'object') reader(place, entry.value);
  else addAt(place, entry.name, { ...UNKNOWN_SETTING, text: shownText(entry.key) });
}

function addFile(place: JsonPlace, root: Node, isKit: IsKitHook): void {
  for (const entry of entriesOf(root)) {
    if (entry.key === 'hooks') addHooks(place, entry.value, isKit);
    else addEntry(place, entry);
  }
}

// Whether the settings set a variable that can change which program or script a hook of the kit starts.
function choosesProgram(root: Node): boolean {
  return entriesOf(valueAt(root, 'env')).some(({ key }) => variableKind(key) === 'runs');
}

// The view keeps each text, so these files get their share of the bytes before anything else does.
function readFirst(view: InspectView): void {
  for (const folder of view.folders) {
    for (const name of [PERSONAL_SETTINGS, SHARED_SETTINGS, '.mcp.json']) view.read(joined(folder, name));
  }
}

/**
 * Adds what the settings files of every `.claude/` folder would run, allow or send, with the kit's hooks marked.
 * It says whether nothing it read can put another program in the place of one that the kit names.
 */
export function addSettingsFindings(view: InspectView, tally: JsonPlace['tally'], kit: KitHooks): boolean {
  readFirst(view);
  const scripts = readKitScripts(view, tally, kit);
  // Set once any settings so far, also of a folder above, could not be read or can change which program a hook starts.
  // From then on no hook counts as the kit's. None in personal settings does either, since the kit writes none there.
  let isDoubtful = false;
  for (const folder of view.folders) {
    const isKit = kitHookCheck(kit, scripts, folder);
    for (const name of [PERSONAL_SETTINGS, SHARED_SETTINGS]) {
      const file = joined(folder, name);
      const json = jsonAt(view, tally, file);
      isDoubtful ||= json === undefined ? view.kindOf(file) !== 'absent' : choosesProgram(json.root);
      if (json === undefined) continue;
      addFile(json.place, json.root, isDoubtful || name === PERSONAL_SETTINGS ? () => false : isKit);
    }
  }
  if (scripts.anyThere) addKitCommands(view, tally, kit.brand);
  return !isDoubtful && scripts.nodeIsClear;
}

/** What the folder's own two settings files say of the sandbox's switch; the personal one counts first. */
export function folderSandbox(view: InspectView): 'on' | 'off' | 'unset' | 'unknown' {
  const ignored = { add: () => undefined, skip: () => undefined };
  for (const file of [PERSONAL_SETTINGS, SHARED_SETTINGS]) {
    const json = jsonAt(view, ignored, file);
    if (json === undefined && view.kindOf(file) !== 'absent') return 'unknown';
    const enabled = valueAt(valueAt(json?.root, 'sandbox'), 'enabled');
    if (enabled !== undefined) return enabled.value === true ? 'on' : 'off';
  }
  return 'unset';
}
