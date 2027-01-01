import path from 'node:path';
import { BRAND } from '../../src/core/brand.ts';
import { roundTrip } from './round-trip.mjs';
import { cellOf, scriptTable } from './script-table.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const EXAMPLE = path.join(ROOT, 'examples', 'ts-app');
// npm pack needs no network; offline mode makes npm fail rather than open a connection (ADR-0018).
const OFFLINE = { npm_config_offline: 'true', npm_config_update_notifier: 'false' };

/** The files a setup really adds to the example project, and how many of them are the kit's own records. */
async function filesWritten() {
  const { added } = await roundTrip(EXAMPLE);
  const records = added.filter((file) => file.startsWith(`${BRAND.stateDir}/`));
  return [added.length, records.length];
}

/** What the kit costs: the tokens of each session's start, and the package, from the scripts that guard their limits. */
export async function cost(warn) {
  const options = { cwd: ROOT, env: OFFLINE, warn };
  const presets = await scriptTable('context-budget.mjs', options);
  const sizes = await scriptTable('check-package.mjs', options);
  const tokens = (preset) => Number(cellOf(presets, ['Preset', preset], 'Always-on tokens'));
  const size = (item) => Number.parseFloat(cellOf(sizes, ['Item', item], 'Size'));
  const [written, records] = await filesWritten();
  return [
    ...['small', 'medium', 'full'].map((preset) => ({
      id: `tokens.${preset}`,
      value: tokens(preset),
      unit: 'tokens',
      exact: true,
    })),
    { id: 'package.bytes', value: Math.round(size('Tarball') * 1000), unit: 'bytes', exact: false },
    { id: 'package.dependencies', value: size('Runtime dependencies'), unit: 'packages', exact: true },
    { id: 'package.filesWritten', value: written, unit: 'files', exact: true },
    { id: 'package.recordsWritten', value: records, unit: 'files', exact: true },
  ];
}
