import type { Unread } from '../inspect/finding.js';
import { shownPath } from '../inspect/shown.js';
import { readStrictJson, type StrictJson } from '../inspect/strict-json.js';
import { TokenTree } from './groups.js';
import { MAX_TOKEN_TEXT, Misread, TooMuch, Work } from './misread.js';
import { TYPES } from './types.js';
import { type PlacedToken, tokenKey, type TokenValue, ValueReader } from './values.js';
import { pathLength, type Report, TokenWalk } from './walk.js';

/** A token that passes the check. */
export interface DesignToken extends TokenValue {
  /** The names from the root to the token, joined by dots, as a reference writes them; text of the file, not escaped. */
  readonly path: string;
  readonly line: number;
}

/** What is wrong at a token or group. */
export interface TokenProblem {
  /** The path of the token or group, escaped and cut. */
  readonly path: string;
  readonly line: number;
  readonly severity: 'error' | 'warning';
  readonly problem: string;
}

/** Everything read from one token file. */
export interface TokenFile {
  readonly ok: true;
  /** The tokens that pass; each other one has an error, or the warning that its type is not in the format. */
  readonly tokens: readonly DesignToken[];
  /** The paths of the other tokens, not escaped, each with its type; for an error, the one it or its group declares. */
  readonly misread: ReadonlyMap<string, string | undefined>;
  /** In the order of their lines. */
  readonly problems: readonly TokenProblem[];
}

/** What one problem costs besides its path: it is escaped, and searched for secrets. */
const REPORT_WORK = 200;

function valueOf(reader: ValueReader, token: PlacedToken, report: Report): TokenValue | undefined {
  const { names, node } = token;
  try {
    const found = reader.read(token);
    if (!TYPES.has(found.type)) {
      const problem = `has the type ${shownPath(found.type)}, which is not in the format, so its value was not checked`;
      report(names, node, problem, true);
    }
    return found;
  } catch (error) {
    if (!(error instanceof Misread)) throw error;
    report(names, error.circular ? node : error.node, error.message);
    return undefined;
  }
}

function readTree({ root, lineOf }: StrictJson, work: Work): TokenFile {
  const problems: TokenProblem[] = [];
  const failed = new Set<string>();
  const tree = new TokenTree(root, work);
  const report: Report = (names, node, problem, isWarning = false) => {
    tree.spend(REPORT_WORK + pathLength(names));
    if (!isWarning) failed.add(tokenKey(names));
    const path = names.length === 0 ? '(top level)' : shownPath(names.join('.'));
    problems.push({ path, line: lineOf(node), severity: isWarning ? 'warning' : 'error', problem });
  };
  const { tokens: placed } = new TokenWalk(tree, report);
  const reader = new ValueReader(tree, placed);
  const tokens: DesignToken[] = [];
  const misread = new Map<string, string | undefined>();
  for (const token of placed) {
    const found = valueOf(reader, token, report);
    const path = token.names.join('.');
    if (found === undefined || !TYPES.has(found.type) || failed.has(tokenKey(token.names))) {
      misread.set(path, found?.type ?? reader.declaredType(token));
    } else tokens.push({ path, line: lineOf(token.node), ...found });
  }
  return { ok: true, tokens, misread, problems: problems.sort((left, right) => left.line - right.line) };
}

/**
 * Reads a design token file (DTCG Format Module 2025.10, ADR-0022): every token with its type and its value, its
 * references resolved, and for each one that is not understood the reason. The file is untrusted: its size, its depth
 * and the work it asks for are capped, and past a cap the whole file is refused. The work also counts to that of the
 * plan that reads the file, if any.
 */
export function readTokens(text: string, plan?: Work): TokenFile | Unread {
  const tooMuch = (problem: string): Unread => ({ ok: false, line: null, reason: 'too-much', problem });
  if (text.length > MAX_TOKEN_TEXT) return tooMuch('it is larger than 4 MB.');
  const json = readStrictJson(text);
  if (!json.ok) return json;
  try {
    plan?.spend(text.length);
    return readTree(json, new Work(plan));
  } catch (error) {
    if (error instanceof TooMuch) return tooMuch(error.message);
    throw error;
  }
}

/** Only the tokens that pass the check, for whatever shows or compares design values; none when the file cannot be read. */
export function understoodTokens(text: string): readonly DesignToken[] {
  const file = readTokens(text);
  return file.ok ? file.tokens : [];
}
