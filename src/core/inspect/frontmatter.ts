import type { Unread } from '../strict-json.js';
import { withoutBom } from '../text.js';

/** One key of plain frontmatter. */
export interface FrontmatterField {
  readonly key: string;
  /** Counted from 1 in the whole file. */
  readonly line: number;
  /**
   * The value on the key's own line, without its quotes; a list on that line as it is written. Empty when there is
   * none or a block of text follows.
   */
  readonly value: string;
  /** The indented lines below the key as they are; they belong to its value, and nothing here has read them. */
  readonly nested: readonly string[];
}

/** A Markdown file split into its frontmatter and the text after it. */
export interface Frontmatter {
  readonly ok: true;
  /** Empty when the file has no frontmatter. */
  readonly fields: readonly FrontmatterField[];
  /** The rest of the file, with LF line ends. */
  readonly body: string;
  /** The line of the file that `body` starts on, counted from 1. */
  readonly bodyLine: number;
}

type Style = 'empty' | 'block' | 'quoted' | 'list' | 'plain';

interface OpenField extends FrontmatterField {
  readonly style: Style;
  readonly nested: string[];
}

const FENCE = '---';
const FIELD = /^([A-Za-z0-9_-]+):(?: (.*))?$/;
const CONTROL = /[^\P{Cc}\t]|[\u2028\u2029]/u;
const TAB_INDENT = /^ *\t/;
/** What gives an unquoted value another meaning in YAML: an indicator at its start, a comment or a key inside. */
const NOT_PLAIN = /^[{}[\],&*!%@`|>#"']|^[-?](?:\s|$)|:(?:\s|$)|\s#/;
/** The keys that run or allow something, at the start of a line, in quotes or not. */
const RISKY_KEY = /^["']?(allowed-tools|hooks|mcpServers|permissionMode)["']?[ \t]*:/gm;
const KEY_INSIDE = /:(?:\s|$)/;
const BLOCK = /^[|>][-+]?$/;
/** A list on one line, of plain words and of quoted ones without an escape: nothing in it can be a key or a comment. */
const SIMPLE_LIST =
  /^\[ *(?:(?:"[^"\\]*"|\w(?:[^\s,[\]{}"'#:]|:(?![\s,\]])| (?=[^\s,\]]))*)(?:, *(?=["\w])| *(?=\]$)))*\]$/;

function unread(line: number, problem: string): Unread {
  return {
    ok: false,
    line,
    reason: 'two-readers',
    problem: `${problem}, which readers may read differently. Nothing in the head of the file was read.`,
  };
}

// The names come from the pattern, so no other text of the folder gets into the kit's words.
function keysSeen(head: string): string {
  const seen = new Set(Array.from(head.matchAll(RISKY_KEY), ([, key = '']) => key));
  return seen.size === 0 ? '' : ` Seen there, not read: ${[...seen].sort().join(', ')}.`;
}

function styleOf(raw: string): Style {
  if (raw === '') return 'empty';
  if (BLOCK.test(raw)) return 'block';
  if (raw.startsWith('[')) return 'list';
  return raw.startsWith('"') || raw.startsWith("'") ? 'quoted' : 'plain';
}

function doubleQuoted(raw: string): string | undefined {
  try {
    const value: unknown = JSON.parse(raw);
    return typeof value === 'string' ? value : undefined;
  } catch {
    // YAML knows escapes that JSON does not; the caller reports such a value as not read.
    return undefined;
  }
}

function singleQuoted(raw: string): string | undefined {
  const inner = raw.slice(1, -1);
  const closed = raw.length > 1 && raw.endsWith("'") && !inner.replaceAll("''", '').includes("'");
  return closed ? inner.replaceAll("''", "'") : undefined;
}

function valueOf(raw: string, style: Style): string | undefined {
  if (style === 'quoted') return raw.startsWith('"') ? doubleQuoted(raw) : singleQuoted(raw);
  if (style === 'list') return SIMPLE_LIST.test(raw) ? raw : undefined;
  if (style === 'plain') return NOT_PLAIN.test(raw) ? undefined : raw;
  return '';
}

function addNested(field: OpenField | undefined, line: string): string | undefined {
  if (TAB_INDENT.test(line)) return 'a line is indented with a tab';
  if (field === undefined) return 'an indented line stands under no key';
  if (field.style === 'quoted' || field.style === 'list') return 'a line follows a closed quote or list';
  const isKey = field.style === 'plain' && KEY_INSIDE.test(line);
  if (isKey) return 'a line that looks like a key continues a value';
  field.nested.push(line);
  return undefined;
}

function fieldIn(line: string, at: number): OpenField | string {
  const [, key, rest = ''] = FIELD.exec(line) ?? [];
  if (key === undefined) return 'a line is no plain "key: value"';
  const raw = rest.trim();
  const style = styleOf(raw);
  const value = valueOf(raw, style);
  return value === undefined ? 'a value is not plain text' : { key, line: at, value, nested: [], style };
}

/** Reads one line, and gives the field that the next indented line belongs to, or what about the line is not plain. */
function addLine(
  fields: Map<string, OpenField>,
  last: OpenField | undefined,
  line: string,
  at: number,
): OpenField | string | undefined {
  if (CONTROL.test(line)) return 'it holds a control character';
  if (/^ *$/.test(line)) {
    last?.nested.push(line);
    return last;
  }
  if (/^[ \t]/.test(line)) return addNested(last, line) ?? last;
  const field = fieldIn(line, at);
  if (typeof field === 'string') return field;
  if (fields.has(field.key)) return 'a key is there twice';
  fields.set(field.key, field);
  return field;
}

function fieldsOf(lines: readonly string[]): FrontmatterField[] | Unread {
  const fields = new Map<string, OpenField>();
  let last: OpenField | undefined;
  for (const [index, line] of lines.entries()) {
    const added = addLine(fields, last, line, index + 2);
    if (typeof added === 'string') return unread(index + 2, added);
    last = added;
  }
  return [...fields.values()].map(({ key, line, value, nested }) => ({ key, line, value, nested }));
}

/**
 * Reads the frontmatter of a skill, agent or command of the inspected folder: `key: value` lines, with the indented
 * lines below a key left as they are. Every other form is not interpreted (ADR-0020, R5), so no key can hide in one.
 */
export function readFrontmatter(text: string): Frontmatter | Unread {
  const source = withoutBom(text).replaceAll('\r\n', '\n');
  if (!source.trimStart().startsWith(FENCE)) return { ok: true, fields: [], body: source, bodyLine: 1 };
  if (!source.startsWith(`${FENCE}\n`)) return unread(1, 'the file starts with an unusual "---"');
  // Claude Code's own pattern ends the frontmatter at the first `---`, even inside a line.
  const end = source.indexOf(FENCE, FENCE.length + 1);
  if (end === -1) return unread(1, 'the frontmatter never ends');
  const after = source.charAt(end + FENCE.length);
  const lines = source.slice(FENCE.length + 1, end).split('\n');
  if (lines.pop() !== '' || (after !== '' && after !== '\n')) {
    return unread(lines.length + 2, 'a line of the frontmatter holds "---" and more');
  }
  const fields = fieldsOf(lines);
  if ('ok' in fields) return { ...fields, problem: fields.problem + keysSeen(source.slice(0, end)) };
  return { ok: true, fields, body: source.slice(end + FENCE.length + 1), bodyLine: lines.length + 3 };
}
