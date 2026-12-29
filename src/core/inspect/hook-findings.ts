import type { Node } from 'jsonc-parser';
import type { ShownText } from './finding.js';
import {
  addAt,
  commandIn,
  eachOf,
  entriesOf,
  itemsOf,
  type JsonPlace,
  valueAt,
  wordsOf,
} from './json-nodes.js';
import type { IsKitHook } from './kit-hooks.js';
import { EVENTS, HOOK_FIELDS, HOOK_TYPES, type Words } from './known-settings.js';
import { shownText, shownUrl } from './shown.js';

const GROUP_FIELDS: ReadonlySet<string> = new Set(['matcher', 'hooks']);

const HOOK_FORM: Words = {
  id: 'hook-form',
  kind: 'unknown',
  problem: 'hooks in a form that this version does not know',
  why: 'A newer Claude Code may run them.',
  fix: "compare them with Claude Code's documentation of hooks.",
};

const OWN_WORDS = {
  why: 'It runs without asking once you trust the folder, and in a `claude -p` run even before.',
  fix: 'read the hook and every file it starts.',
};
const KIT_WORDS = {
  why: "It is the kit's own, byte for byte. It can still run the project's tools and the commands its config names.",
  fix: "read the commands listed for the kit's config first, then keep it if you want the kit here.",
};

function hookText(type: string, handler: Node): { readonly text: ShownText; readonly at: Node } {
  if (type === 'command') {
    const { text, at } = commandIn(handler);
    return { text: shownText(text), at };
  }
  if (type === 'http') {
    const url = valueAt(handler, 'url');
    return { text: shownUrl(wordsOf(url)), at: url ?? handler };
  }
  const main = valueAt(handler, type === 'mcp_tool' ? 'tool' : 'prompt');
  const input = type === 'mcp_tool' ? valueAt(handler, 'input') : undefined;
  const words = [valueAt(handler, 'server'), main, input].map(wordsOf).filter((word) => word !== '');
  return { text: shownText(words.join(' ')), at: main ?? handler };
}

function addUnknownFields(place: JsonPlace, node: Node, known: ReadonlySet<string> | undefined): void {
  for (const { key, name } of entriesOf(node)) {
    if (known?.has(key) === true) continue;
    const problem = 'a field of a hook that this version does not know';
    addAt(place, name, { ...HOOK_FORM, id: 'hook-field', problem, text: shownText(key) });
  }
}

function addSentVariables(place: JsonPlace, handler: Node): void {
  for (const name of eachOf(valueAt(handler, 'allowedEnvVars'))) {
    addAt(place, name, {
      id: 'hook-sends-variable',
      kind: 'sends',
      problem: 'an environment variable of yours that a hook may send to its server',
      why: 'It can hold a credential.',
      fix: 'take it out unless you know the server.',
      text: shownText(wordsOf(name)),
    });
  }
}

function addHandler(place: JsonPlace, event: string, handler: Node, kit: boolean): void {
  const named = valueAt(handler, 'type');
  const type = wordsOf(named);
  const does = HOOK_TYPES.get(type);
  if (does === undefined) {
    const problem = 'a hook of a type that this version does not know';
    addAt(place, named ?? handler, { ...HOOK_FORM, id: 'hook-type', problem, text: shownText(type) });
    return;
  }
  const when = EVENTS.has(event) ? event : 'an event that this version does not know';
  const { text, at } = hookText(type, handler);
  addAt(place, at, {
    id: `hook-${type.replace('_', '-')}`,
    kind: 'runs',
    problem: `${does}, on ${when}`,
    ...(kit ? KIT_WORDS : OWN_WORDS),
    text,
    kit,
  });
  addSentVariables(place, handler);
  addUnknownFields(place, handler, HOOK_FIELDS.get(type));
}

/** Adds every hook of a settings file. */
export function addHooks(place: JsonPlace, hooks: Node, isKit: IsKitHook): void {
  if (hooks.type !== 'object') addAt(place, hooks, HOOK_FORM);
  for (const { key: event, name, value } of entriesOf(hooks)) {
    if (value.type !== 'array') addAt(place, name, HOOK_FORM);
    for (const group of itemsOf(value)) {
      const handlers = valueAt(group, 'hooks');
      if (handlers?.type !== 'array') addAt(place, group, HOOK_FORM);
      else addUnknownFields(place, group, GROUP_FIELDS);
      const kit = isKit(event, group);
      for (const handler of itemsOf(handlers)) addHandler(place, event, handler, kit);
    }
  }
}
