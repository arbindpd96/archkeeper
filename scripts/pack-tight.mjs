#!/usr/bin/env node
import { exitWith } from './lib.mjs';
import { packTight } from './tight-tarball.mjs';

const [destination, ...extra] = process.argv.slice(2);
if (destination === undefined || extra.length > 0) {
  exitWith('Usage: node scripts/pack-tight.mjs <destination>, which prints the name of the tarball', 2);
}
process.stdout.write(`${packTight(process.cwd(), destination, 'Run npm run build first.').filename}\n`);
