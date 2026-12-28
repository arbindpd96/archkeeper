import { findNodeAtLocation, type Node } from 'jsonc-parser';
import { loadedText } from '../loaded-text.js';
import { MCP_FILE, SETTINGS_FILE } from '../manifest-schema.js';
import { linesAt } from '../token-places.js';
import { toLf } from '../text.js';
import type { Found } from './install.js';
import { textOf, treeOf } from './project-settings.js';
import type { MemoryView } from './view.js';

const CLAUDE_MD = 'CLAUDE.md';
const MOST_LINES = 100;
/** From here on MEM-12 warns. */
const MEMORY_CHECK_LINES = 200;
/** The events on which Claude Code reads a handler's `if` (reference §1.2). */
const TOOL_EVENTS = new Set([
  'PreToolUse',
  'PostToolUse',
  'PostToolUseFailure',
  'PermissionRequest',
  'PermissionDenied',
]);

type Told = Pick<Found, 'severity' | 'problem' | 'why' | 'fix'>;
type At = (node: Node, told: Told) => Found;

interface Handler {
  readonly event: string;
  readonly node: Node;
}

function unread(id: string, file: string): Found {
  return {
    id,
    severity: 'info',
    file,
    line: null,
    problem: 'doctor could not read this file as JSON, so it is not checked.',
    why: 'Claude Code may leave it out too, with the hooks, rules or servers in it.',
    fix: 'make it a regular file in the project that holds one JSON object.',
  };
}

function checkedJson(
  view: MemoryView,
  file: string,
  id: string,
  check: (root: Node, at: At) => Found[],
): Found[] {
  if (view.real(file).kind === 'missing') return [];
  const text = textOf(view, file);
  const root = text === undefined ? undefined : treeOf(text);
  if (text === undefined || root?.type !== 'object') return [unread(id, file)];
  return check(root, (node, told) => ({ id, file, line: linesAt(text, [node.offset])[0] ?? null, ...told }));
}

function handlersIn(root: Node): Handler[] {
  const events = findNodeAtLocation(root, ['hooks']);
  if (events?.type !== 'object') return [];
  return (events.children ?? []).flatMap((property) => {
    const [name, groups] = property.children ?? [];
    return (groups?.children ?? []).flatMap((group) =>
      (findNodeAtLocation(group, ['hooks'])?.children ?? []).map((node) => ({
        event: String(name?.value),
        node,
      })),
    );
  });
}

function handlerFindings({ event, node }: Handler, hookDir: string, at: At): Found[] {
  const once = findNodeAtLocation(node, ['once']);
  const condition = findNodeAtLocation(node, ['if']);
  const command = findNodeAtLocation(node, ['command']);
  const words = String(command?.value).replaceAll('\\', '/');
  const isShell = findNodeAtLocation(node, ['args']) === undefined && words.includes(`${hookDir}/`);
  return [
    ...(once === undefined
      ? []
      : [
          at(once, {
            severity: 'warn',
            problem: 'this hook sets once, which Claude Code ignores in a settings file.',
            why: 'the hook runs every time, not once; only a skill’s frontmatter may set it.',
            fix: 'delete the once key.',
          }),
        ]),
    ...(condition === undefined || TOOL_EVENTS.has(event)
      ? []
      : [
          at(condition, {
            severity: 'warn',
            problem: 'this hook sets if on an event that is not about a tool, so it never runs.',
            why: 'Claude Code reads if only on tool events, and skips a hook that sets it on any other.',
            fix: 'delete the if key.',
          }),
        ]),
    ...(command === undefined || !isShell
      ? []
      : [
          at(command, {
            severity: 'warn',
            problem: 'this runs a kit hook through a shell, not in exec form.',
            why: 'a shell may be missing or split a path with a space, and then the hook does not run.',
            fix: 'set command to node and args to a list with the script’s path, as the kit writes it.',
          }),
        ]),
  ];
}

/** INS-11: settings that Claude Code ignores in a project, or that change how it asks for everyone in the project. */
export function settingsFindings(view: MemoryView, hookDir: string): Found[] {
  return checkedJson(view, SETTINGS_FILE, 'INS-11', (root, at) => {
    const auto = findNodeAtLocation(root, ['autoMode']);
    const mode = findNodeAtLocation(root, ['permissions', 'defaultMode']);
    return [
      ...(auto === undefined
        ? []
        : [
            at(auto, {
              severity: 'warn',
              problem: 'this sets autoMode, which Claude Code does not read from project settings.',
              why: 'the rules in it look active and are not.',
              fix: 'move autoMode to ~/.claude/settings.json.',
            }),
          ]),
      ...(mode === undefined
        ? []
        : [
            at(mode, {
              severity: 'warn',
              problem: 'this sets permissions.defaultMode for everyone who works in the project.',
              why: 'the mode decides what Claude Code asks about, which each person should choose.',
              fix: 'move permissions.defaultMode to your own ~/.claude/settings.json.',
            }),
          ]),
      ...handlersIn(root).flatMap((handler) => handlerFindings(handler, hookDir, at)),
    ];
  });
}

/** INS-12: an MCP server without a `type`, which Claude Code starts as a program, so one with a `url` fails. */
export function mcpFindings(view: MemoryView): Found[] {
  return checkedJson(view, MCP_FILE, 'INS-12', (root, at) => {
    const servers = findNodeAtLocation(root, ['mcpServers'])?.children ?? [];
    return servers
      .flatMap((property) => property.children?.[1] ?? [])
      .filter((server) => server.type === 'object' && findNodeAtLocation(server, ['type']) === undefined)
      .map((server) => {
        const remote = findNodeAtLocation(server, ['url']) !== undefined;
        return at(server, {
          severity: remote ? 'error' : 'info',
          problem: `this MCP server has ${remote ? 'a url but ' : ''}no type, so Claude Code takes it for a stdio one.`,
          why: remote ? 'a stdio server needs a command, so this one never starts.' : 'it works, unsaid.',
          fix: remote ? 'add "type": "http", or sse or ws if the server says so.' : 'add "type": "stdio".',
        });
      });
  });
}

/** INS-13: a CLAUDE.md over the kit's 100 lines, up to where MEM-12 takes over. */
export function lengthFindings(view: MemoryView): Found[] {
  const text = loadedText(toLf(view.read(CLAUDE_MD) ?? '')).trimEnd();
  const lines = text.split('\n').length;
  if (lines <= MOST_LINES || lines >= MEMORY_CHECK_LINES) return [];
  return [
    {
      id: 'INS-13',
      severity: 'warn',
      file: CLAUDE_MD,
      line: null,
      problem: `this file loads ${String(lines)} lines in every session; the kit aims for ${String(MOST_LINES)} or fewer.`,
      why: 'Claude follows a short CLAUDE.md more closely, and every line costs context.',
      fix: 'move topic sections into .claude/rules/ files with paths:, or into a skill.',
    },
  ];
}
