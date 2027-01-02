import { findSecret } from '../../src/core/secrets.js';
import { isRecord } from '../../src/core/text.js';

// JSON escapes quotes and line breaks, which can hide a secret from the patterns, so each text is also read decoded.
function textsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(textsIn);
  return isRecord(value) ? Object.entries(value).flatMap(([name, item]) => [name, ...textsIn(item)]) : [];
}

/**
 * Names the kind of secret in one JSON line, never the secret itself.
 * `used` is the key or token that pays, if any, and `called` what to name it.
 */
export function leakIn(line: string, used?: string, called = 'the API key in use'): string | undefined {
  const texts = [line, ...textsIn(JSON.parse(line))];
  const holdsIt = used !== undefined && used !== '' && texts.some((text) => text.includes(used));
  if (holdsIt) return called;
  for (const text of texts) {
    const found = findSecret(text);
    if (found !== undefined) return found.name;
  }
  return undefined;
}

/** Lists why a file of results or conversations must not be published: a likely secret, a line that is not JSON, no lines. */
export function publishProblems(jsonl: string): string[] {
  const lines = jsonl.split('\n').filter((line) => line.trim() !== '');
  if (lines.length === 0) return ['the file holds no lines'];
  return lines.flatMap((line, index) => {
    const where = `line ${String(index + 1)}`;
    try {
      const leak = leakIn(line);
      return leak === undefined ? [] : [`${where} holds a likely secret: ${leak}`];
    } catch {
      return [`${where} is not JSON`];
    }
  });
}
