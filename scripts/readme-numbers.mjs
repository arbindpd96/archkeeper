import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

// CI's tarball is up to 1.4 kB larger than a Mac's, and small kit changes should not each need a README edit.
const TOLERANCE = 0.05;

const numberIn = (cell) => Number(/\d[\d,.]*/.exec(cell)?.[0].replaceAll(',', ''));

/** Reads the README's Lightness table as a map from label to its `now` and `limit` numbers. */
export function lightnessRows(root) {
  const file = path.join(root, 'README.md');
  if (!existsSync(file)) return new Map();
  const [, section = ''] = readFileSync(file, 'utf8').split(/^## Lightness$/m);
  const lines = section
    .split(/^## /m)[0]
    .split(/\r?\n/)
    .filter((line) => line.startsWith('|'));
  return new Map(
    lines.slice(2).map((line) => {
      const [, label, now, limit] = line.split('|').map((cell) => cell.trim());
      return [label, { now: numberIn(now), limit: numberIn(limit) }];
    }),
  );
}

/** Lists the README's Lightness row `label` as a problem when it is over 5% away from the number just measured. */
export function staleNumber(root, label, measured) {
  const row = lightnessRows(root).get(label);
  if (row === undefined || Math.abs(row.now - measured) <= measured * TOLERANCE) return [];
  return [
    `README.md's Lightness table says ${row.now} for ${label}, but it is ${measured}; correct the table`,
  ];
}
