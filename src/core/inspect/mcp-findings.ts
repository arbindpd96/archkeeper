import type { Node } from 'jsonc-parser';
import { entriesOf, type JsonEntry, valueAt, wordsOf } from '../json-nodes.js';
import { addAt, commandIn, jsonAt, type JsonPlace } from './json-places.js';
import type { Words } from './known-settings.js';
import { addVariables } from './settings-findings.js';
import { joined } from '../paths.js';
import { shownText, shownUrl } from '../shown.js';
import type { InspectView } from './view.js';

/** The server types that https://code.claude.com/docs/en/mcp named on `2026-12-29`; without one it is `stdio`. */
const TYPES: ReadonlySet<string> = new Set(['', 'stdio', 'http', 'sse', 'ws', 'streamable-http']);
/** The fields of a server on the same page. */
const FIELDS: ReadonlySet<string> = new Set(
  'type command args env url headers headersHelper oauth timeout alwaysLoad discoveryCache'.split(' '),
);
const VARIABLE = /\$\{(\w+)/g;

const UNKNOWN: Words = {
  id: 'mcp-form',
  kind: 'unknown',
  problem: 'an entry in a form that this version does not know',
  why: 'A newer Claude Code may start something through it.',
  fix: "compare it with Claude Code's documentation of MCP.",
};

function addSentVariables(place: JsonPlace, value: Node): void {
  for (const [, name = ''] of wordsOf(value).matchAll(VARIABLE)) {
    addAt(place, value, {
      id: 'mcp-sends-variable',
      kind: 'sends',
      problem: 'an environment variable of yours that goes to an MCP server',
      why: 'It can hold a credential.',
      fix: 'take it out unless you know the server.',
      text: shownText(name),
    });
  }
}

function addRemote(place: JsonPlace, server: Node): void {
  const url = valueAt(server, 'url');
  const login = valueAt(valueAt(server, 'oauth'), 'authServerMetadataUrl');
  for (const address of [url, login]) {
    if (address === undefined) continue;
    addAt(place, address, {
      id: address === login ? 'mcp-login' : 'mcp-remote',
      kind: 'sends',
      problem:
        address === login ? 'an address that says where you sign in' : 'an MCP server on another machine',
      why: 'What Claude passes to its tools goes there, and a `claude -p` run connects without asking.',
      fix: 'refuse the server when Claude Code asks, unless you know it.',
      text: shownUrl(wordsOf(address)),
    });
  }
  for (const value of [url, ...entriesOf(valueAt(server, 'headers')).map((header) => header.value)]) {
    if (value !== undefined) addSentVariables(place, value);
  }
}

function addServer(place: JsonPlace, { name, value: server }: JsonEntry): void {
  const type = valueAt(server, 'type');
  const helper = valueAt(server, 'headersHelper');
  const [command, url] = ['command', 'url'].map((key) => valueAt(server, key));
  if ((command ?? url) === undefined || !TYPES.has(wordsOf(type))) addAt(place, type ?? name, UNKNOWN);
  if (command !== undefined) {
    const { text, at } = commandIn(server);
    addAt(place, at, {
      id: 'mcp-local',
      kind: 'runs',
      problem: 'an MCP server that is a program on your machine',
      why: 'It runs outside the sandbox, and a `claude -p` run starts it without asking.',
      fix: 'refuse the server when Claude Code asks, unless you know the program.',
      text: shownText(text),
    });
  }
  if (helper !== undefined) {
    addAt(place, helper, {
      id: 'mcp-headers-command',
      kind: 'runs',
      problem: 'a command that prints headers for an MCP server',
      why: 'It runs at each connection once you trust the folder.',
      fix: 'read the command and what it starts.',
      text: shownText(wordsOf(helper)),
    });
  }
  for (const { key, name: field } of entriesOf(server)) {
    if (!FIELDS.has(key)) addAt(place, field, { ...UNKNOWN, id: 'mcp-field', text: shownText(key) });
  }
  addRemote(place, server);
  addVariables(place, valueAt(server, 'env'));
}

/** Adds what the `.mcp.json` of every folder would start, and where it would connect. */
export function addMcpFindings(view: InspectView, tally: JsonPlace['tally']): void {
  for (const folder of view.folders) {
    const json = jsonAt(view, tally, joined(folder, '.mcp.json'));
    if (json === undefined) continue;
    const { place, root } = json;
    for (const { key, name, value } of entriesOf(root)) {
      const known = key === '$schema' || (key === 'mcpServers' && value.type === 'object');
      if (!known) addAt(place, name, UNKNOWN);
    }
    for (const server of entriesOf(valueAt(root, 'mcpServers'))) addServer(place, server);
  }
}
