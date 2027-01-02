import { execFileSync } from 'node:child_process';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { importsOf } from './markdown-imports.mjs';
import './ts-resolve.mjs';

// The kit's own reading, so that doctor and the context budget never count a file differently.
const { loadedText } = await import('../src/core/loaded-text.ts');

export { importsOf };

/** Characters per token in the estimate ADR-0017 fixes. */
export const CHARS_PER_TOKEN = 4;

// Claude Code follows imports up to four hops deep (reference §2.1).
const MAX_IMPORT_DEPTH = 4;
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const MISSING = new Set(['ENOENT', 'ENOTDIR']);

/** Returns `fallback` for a path that does not exist and rethrows any other error, which must not lower a count. */
function absentOr(error, fallback) {
  if (MISSING.has(error?.code)) return fallback;
  throw error;
}

/** Reads a regular file's bytes, or returns undefined when it is absent, a link or a folder. */
function readBytes(file) {
  try {
    return lstatSync(file).isFile() ? readFileSync(file) : undefined;
  } catch (error) {
    return absentOr(error, undefined);
  }
}

/** Reads a regular file as text, or returns undefined when it is absent, a link or a folder. */
function readText(file) {
  return readBytes(file)?.toString('utf8');
}

function inside(root, file) {
  const relative = path.relative(root, file);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** Characters of CLAUDE.md, `.claude/CLAUDE.md` and every project file they import, each counted once. */
function instructionChars(root) {
  const seen = new Set();
  let chars = 0;
  const visit = (file, depth) => {
    if (seen.has(file) || depth > MAX_IMPORT_DEPTH || !inside(root, file)) return;
    const bytes = readBytes(file);
    if (bytes === undefined) return;
    seen.add(file);
    const text = bytes.toString('utf8');
    chars += loadedText(text).length;
    const folder = path.dirname(file);
    for (const target of importsOf(text, bytes.length)) visit(path.resolve(folder, target), depth + 1);
  };
  for (const entry of ['CLAUDE.md', '.claude/CLAUDE.md']) visit(path.join(root, entry), 0);
  return chars;
}

/** Every file under `folder` whose name ends in `.md`, at any depth. */
function markdownFiles(folder) {
  let entries;
  try {
    entries = readdirSync(folder, { withFileTypes: true, recursive: true });
  } catch (error) {
    return absentOr(error, []);
  }
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => path.join(entry.parentPath, entry.name));
}

/** A frontmatter key's one-line value, unquoted, or undefined when the text has no such key. */
function frontmatterValue(text, key) {
  const block = FRONTMATTER.exec(text)?.[1] ?? '';
  const line = block.split(/\r?\n/).find((candidate) => candidate.startsWith(`${key}:`));
  return line
    ?.slice(key.length + 1)
    .trim()
    .replace(/^(["'])(.*)\1$/, '$2');
}

/** Characters of the rules without `paths:`, which load in every session (reference §2.2). */
function ruleChars(root) {
  return markdownFiles(path.join(root, '.claude', 'rules'))
    .map((file) => readText(file) ?? '')
    .filter((text) => frontmatterValue(text, 'paths') === undefined)
    .reduce((sum, text) => sum + loadedText(text).length, 0);
}

const descriptionChars = (texts) =>
  texts.reduce((sum, text) => sum + (frontmatterValue(text, 'description') ?? '').length, 0);

/** Characters of the descriptions of skills Claude may invoke on its own, which sit in every session's index. */
function skillChars(root) {
  const skills = markdownFiles(path.join(root, '.claude', 'skills'))
    .filter((file) => path.basename(file) === 'SKILL.md')
    .map((file) => readText(file) ?? '')
    .filter((text) => frontmatterValue(text, 'disable-model-invocation') !== 'true');
  return descriptionChars(skills);
}

/** Characters of the descriptions of the agents in a folder, or 0 without one. */
function agentChars(folder) {
  if (folder === undefined) return 0;
  return descriptionChars(markdownFiles(folder).map((file) => readText(file) ?? ''));
}

/** Characters that the built session-start at `hook` really says when a session starts in the project at `root`. */
export function sessionStartChars(root, hook) {
  const output = execFileSync(process.execPath, [hook], {
    input: JSON.stringify({ source: 'startup' }),
    env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    encoding: 'utf8',
  });
  return JSON.parse(output).hookSpecificOutput.additionalContext.length;
}

/**
 * Estimates what Claude Code loads in every session of the project at `root`, in characters and tokens (ADR-0017).
 * The SessionStart output counts at its cap, and the plugin's agents only when `agentsFolder` is given.
 */
export function alwaysOnContext(root, sessionStartCap, agentsFolder) {
  const parts = {
    instructions: instructionChars(root),
    rules: ruleChars(root),
    skills: skillChars(root),
    agents: agentChars(agentsFolder),
    sessionStart: sessionStartCap,
  };
  const chars = Object.values(parts).reduce((sum, value) => sum + value, 0);
  return { ...parts, chars, tokens: Math.ceil(chars / CHARS_PER_TOKEN) };
}
