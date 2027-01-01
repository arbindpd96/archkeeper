import { MessageChannel, receiveMessageOnPort, Worker } from 'node:worker_threads';
import { Lexer } from 'marked';

// The twin of src/core/memory-imports.ts. It needs no work limit, since it reads only the kit's own output.
// docs/decisions.md says why a script may import marked.
const MEMORY_FILE_BYTES = 4_194_304;
// Claude Code's own stack lets marked nest about four times deeper than Node.js's default does.
// A smaller stack than Claude Code's would miss imports.
const WORKER_STACK_MB = 8;
const WORKER_WAIT_MS = 120_000;
const BYTE_ORDER_MARK = '\uFEFF';
const FRONTMATTER = /^---\s*\n([\s\S]*?)---\s*\n?/;
const IMPORT = /(?:^|\s)@((?:[^\s\\]|\\ )+)/g;
const SYMBOLS_ONLY = /^[#%^&*()]+/;
const PATH_START = /^[a-zA-Z0-9._-]/;
const LEADING_SEPARATOR = /^[\\/]/;
const SKIPPED_TYPES = new Set(['code', 'codespan']);

/** Thrown where Claude Code's path expansion throws, which makes it skip the whole memory file. */
class SkippedFile extends Error {}

/** The text after a leading byte-order mark and YAML frontmatter, or the text unchanged when it has none. */
function withoutFrontmatter(text) {
  const body = text.startsWith(BYTE_ORDER_MARK) ? text.slice(1) : text;
  const frontmatter = body.includes('---', 3) ? FRONTMATTER.exec(body) : null;
  return frontmatter === null ? text : body.slice(frontmatter[0].length);
}

function importable(path) {
  if (path.startsWith('./') || path.startsWith('~/') || (path.startsWith('/') && path !== '/')) return true;
  return !path.startsWith('@') && !SYMBOLS_ONLY.test(path) && PATH_START.test(path);
}

function addImports(text, found) {
  for (const match of text.matchAll(IMPORT)) {
    const path = (match[1] ?? '').split('#', 1)[0].replaceAll('\\ ', ' ');
    if (path === '' || !importable(path)) continue;
    if (path.includes('\0')) {
      // Claude Code drops some paths with a leading separator, such as UNC paths, before the NUL can stop it.
      // So only a NUL in any other path surely skips the whole file.
      if (LEADING_SEPARATOR.test(path)) continue;
      throw new SkippedFile('a NUL in an import path');
    }
    found.add(path.trim());
  }
}

/** The text with every closed HTML comment cut out, as /<!--[\s\S]*?-->/g cuts them, in linear time. */
function withoutComments(text) {
  let kept = '';
  let from = 0;
  let start = text.indexOf('<!--');
  while (start !== -1) {
    const end = text.indexOf('-->', start + 4);
    if (end === -1) break;
    kept += text.slice(from, start);
    from = end + 3;
    start = text.indexOf('<!--', from);
  }
  return kept + text.slice(from);
}

/** What an HTML token that opens with a closed comment leaves once its comments are cut out; '' otherwise. */
function commentLeftover(raw) {
  const opened = raw.trimStart();
  return opened.startsWith('<!--') && opened.includes('-->') ? withoutComments(raw) : '';
}

function walk(tokens, found) {
  for (const token of tokens) {
    if (SKIPPED_TYPES.has(token.type)) continue;
    if (token.type === 'html') {
      const left = commentLeftover(token.raw ?? '');
      if (left.trim().length > 0) addImports(left, found);
      continue;
    }
    if (token.type === 'text') addImports(token.text ?? '', found);
    walk(token.tokens ?? [], found);
    walk(token.items ?? [], found);
  }
}

/** Lexes `text` and lists its imports on the calling thread; markdown-imports-worker.mjs runs it for importsOf. */
export function importsInText(text) {
  const tokens = new Lexer({ gfm: false }).lex(withoutFrontmatter(text));
  const found = new Set();
  try {
    walk(tokens, found);
  } catch (error) {
    if (error instanceof SkippedFile) return [];
    throw error;
  }
  return [...found];
}

let worker;

function startedWorker() {
  if (worker !== undefined) return worker;
  const { port1, port2 } = new MessageChannel();
  const signal = new Int32Array(new SharedArrayBuffer(4));
  new Worker(new URL('markdown-imports-worker.mjs', import.meta.url), {
    workerData: { port: port2, signal },
    transferList: [port2],
    resourceLimits: { stackSizeMb: WORKER_STACK_MB },
  }).unref();
  worker = { port: port1, signal };
  return worker;
}

/** Reads a text's imports on the worker thread, and waits for them so that importsOf stays synchronous. */
function importsOnWorker(text) {
  const { port, signal } = startedWorker();
  Atomics.store(signal, 0, 0);
  port.postMessage(text);
  if (Atomics.wait(signal, 0, 0, WORKER_WAIT_MS) === 'timed-out') {
    throw new Error(`The import reader's worker did not answer within ${String(WORKER_WAIT_MS / 1000)} s.`);
  }
  const reply = receiveMessageOnPort(port)?.message;
  // The kit never writes a text marked cannot lex. Counting no import for one would hide an error.
  if (reply?.imports === undefined) {
    throw new Error(`marked could not lex a memory file: ${String(reply?.error)}`);
  }
  return reply.imports;
}

/**
 * Lists the `@path` imports Claude Code reads in a memory file's text, or none for a file it skips (reference §2.1).
 * Give `bytes`, the size on disk, for a file that may not be UTF-8: its text is longer than the file.
 * Throws for a text that marked cannot lex.
 */
export function importsOf(text, bytes = Buffer.byteLength(text, 'utf8')) {
  if (bytes > MEMORY_FILE_BYTES || !text.includes('@')) return [];
  return importsOnWorker(text);
}
