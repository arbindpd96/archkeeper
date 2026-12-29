const OPEN = '<!--';
const CLOSE = '-->';

/** The first `-->` at or after some place: its line, and whether only blanks follow it there. */
interface Close {
  readonly line: number;
  readonly bare: boolean;
}

function closeIn(line: string, index: number, from: number): Close | undefined {
  const at = line.indexOf(CLOSE, from);
  return at === -1 ? undefined : { line: index, bare: line.slice(at + CLOSE.length).trim() === '' };
}

function closeBelow(lines: readonly string[], index: number): Close {
  for (let next = index + 1; next < lines.length; next += 1) {
    const close = closeIn(lines[next] ?? '', next, 0);
    if (close !== undefined) return close;
  }
  return { line: lines.length, bare: false };
}

/**
 * The text Claude Code keeps of an instruction file: block-level HTML comments, such as markers, cost nothing,
 * including one that spans lines. A comment that starts mid-line is text, and an unclosed one is kept.
 */
export function loadedText(text: string): string {
  const kept: string[] = [];
  const lines = text.split(/\r?\n/);
  let resume = 0;
  // Kept from one comment to the next, so that many unclosed comments never rescan the same lines.
  let below: Close = { line: -1, bare: false };
  for (const [index, line] of lines.entries()) {
    if (index < resume) continue;
    let close: Close | undefined;
    if (line.trimStart().startsWith(OPEN)) {
      close = closeIn(line, index, line.indexOf(OPEN) + OPEN.length);
      if (close === undefined && below.line <= index) below = closeBelow(lines, index);
      close ??= below;
    }
    if (close?.bare === true) resume = close.line + 1;
    else kept.push(line);
  }
  return kept.join('\n');
}
