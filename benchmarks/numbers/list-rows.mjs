import { readFileSync } from 'node:fs';
import path from 'node:path';
import { readTypedResult } from '../agent-commands/result.mjs';
import { accidents, readAccidents } from './accidents.mjs';

const BENCHMARKS = path.resolve(import.meta.dirname, '..');
const ACCIDENTS = path.join(BENCHMARKS, 'accidents', 'list.json');
const FIXED = path.join(BENCHMARKS, 'accidents', 'fixed.json');
const TYPED = path.join(BENCHMARKS, 'agent-commands', 'result.json');

const rowsOf = (prefix, counts, more) =>
  Object.entries(counts).map(([name, value]) => ({
    id: `${prefix}.${name}`,
    value,
    unit: 'commands',
    exact: true,
    ...more,
  }));

/** Counts the commands behind accidents, and adds the two fixed numbers of `fixed.json` with their sources. */
export async function accidentRows({ kit, setup, file = ACCIDENTS } = {}) {
  const { entries, sha256: list } = readAccidents(file);
  const { counts } = await accidents(entries, { kit, setup });
  const { total, refused, asks, passes } = counts;
  const fixed = Object.entries(JSON.parse(readFileSync(FIXED, 'utf8')));
  return [
    ...rowsOf('accidents', { total, refused, asks, passes }, { list }),
    ...fixed.flatMap(([name, { value, source }]) => rowsOf('accidents', { [name]: value }, { list, source })),
  ];
}

/**
 * The counts of the commands Claude Code typed, as `agent-commands/count.mjs` wrote them, and none before that.
 * They are copied, never measured here: that list is counted once, by hand.
 */
export function typedRows(file = TYPED) {
  const { list, kits } = readTypedResult(file);
  return kits
    .filter(({ passes }) => passes !== null)
    .flatMap(({ version, passes, asks, refused, fixedRule }) =>
      rowsOf(
        `typed.${version}`,
        { total: list.commands, passes, asks, refused, fixedRule },
        { list: list.sha256, source: 'benchmarks/agent-commands/result.json' },
      ),
    );
}
