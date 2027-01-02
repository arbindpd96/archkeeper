import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { format } from 'prettier';

const TIMES = path.resolve(import.meta.dirname, '../test/file-times.json');
const USAGE = 'Usage: node scripts/test-times.mjs <linux|darwin|win32> <log of a CI job>...';
/** A file that takes less counts with the average of all such files. */
const LISTED_FROM_SECONDS = 3;
/** What a file costs beside its tests: a worker of its own and its imports. */
const START_SECONDS = 0.3;

const ANSI = new RegExp(String.raw`\x1b\[[0-9;]*m`, 'g');
const ROW = /(test\/\S+\.test\.ts) \(\d+ tests?[^)]*\)\s*(\d+)\s*ms/;

const average = (numbers) => numbers.reduce((sum, number) => sum + number, 0) / Math.max(1, numbers.length);

/** The seconds each test file took, from what vitest printed: the average where several logs hold a file. */
export function timesIn(logs) {
  const seen = new Map();
  for (const line of logs.flatMap((log) => log.replace(ANSI, '').split('\n'))) {
    const [, file, milliseconds] = ROW.exec(line) ?? [];
    if (file !== undefined) seen.set(file, [...(seen.get(file) ?? []), Number(milliseconds) / 1000]);
  }
  const files = [...seen].map(([file, seconds]) => [file, average(seconds) + START_SECONDS]);
  const isListed = ([, seconds]) => seconds >= LISTED_FROM_SECONDS;
  const listed = files.filter(isListed).map(([file, seconds]) => [file, Math.round(seconds)]);
  const others = files.filter((file) => !isListed(file)).map(([, seconds]) => seconds);
  return {
    rest: Math.round(average(others) * 100) / 100,
    files: Object.fromEntries(listed.toSorted(([a], [b]) => (a < b ? -1 : 1))),
  };
}

async function main([system, ...logs]) {
  if (!['linux', 'darwin', 'win32'].includes(system) || logs.length === 0) throw new Error(USAGE);
  const times = timesIn(logs.map((log) => readFileSync(log, 'utf8')));
  if (Object.keys(times.files).length === 0) {
    throw new Error(`No test file with its time in ${logs.join(', ')}`);
  }
  const all = { ...JSON.parse(readFileSync(TIMES, 'utf8')), [system]: times };
  writeFileSync(TIMES, await format(JSON.stringify(all), { parser: 'json', printWidth: 110 }));
}

if (process.argv[1] === import.meta.filename) await main(process.argv.slice(2));
