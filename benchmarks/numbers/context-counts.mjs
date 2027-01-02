import { readFileSync } from 'node:fs';
import path from 'node:path';

const COUNTS = path.join(import.meta.dirname, 'context-counts.json');
const TOLERANCE = 0.05;

/**
 * The tokens of each size as Claude Code itself counted them, in a new project and in the largest example, and what the
 * plugin adds. They are copied: only Claude Code can count them.
 */
export function contextRows(file = COUNTS) {
  const { claudeCode, date, plugin, largest, estimated, new: fresh } = JSON.parse(readFileSync(file, 'utf8'));
  const row = (name, value, more) => ({
    id: `context.${name}`,
    value,
    unit: 'tokens',
    exact: true,
    source: `/context all in Claude Code ${claudeCode}, ${date}`,
    ...more,
  });
  return [
    ...Object.entries(fresh).map(([size, value]) => row(`new.${size}`, value)),
    ...Object.entries(largest).map(([size, value]) =>
      row(`largest.${size}`, value, { estimated: estimated[size] }),
    ),
    row('plugin', plugin),
  ];
}

/**
 * Names each size whose estimate (`tokens.<size>`) is over 5% away from that on the day Claude Code counted it.
 * A release then needs a new count, which only a signed-in Claude Code can make.
 */
export function movedSinceCount(rows) {
  const measured = new Map(rows.map(({ id, value }) => [id, value]));
  return rows.flatMap(({ id, estimated }) => {
    const size = id.split('.').at(-1);
    const now = measured.get(`tokens.${size}`);
    if (estimated === undefined || now === undefined) return [];
    if (Math.abs(now - estimated) <= estimated * TOLERANCE) return [];
    return [`${size} was ${estimated} tokens by our estimate when Claude Code counted it, and is ${now} now`];
  });
}
