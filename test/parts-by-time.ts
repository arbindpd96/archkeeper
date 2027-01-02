import path from 'node:path';
import { BaseSequencer, type TestSpecification } from 'vitest/node';
import measured from './file-times.json' with { type: 'json' };

/** Seconds by test file on one system, and `rest` for each file that is not listed. */
export interface FileTimes {
  readonly rest: number;
  readonly files: Readonly<Record<string, number>>;
}

/** What `scripts/test-times.mjs` read from CI's logs, by the name Node.js gives a system. */
export const FILE_TIMES: Readonly<Record<string, FileTimes>> = measured;

/** The times of a system, or those of Linux for one that CI does not run on. */
export function timesOn(system: string): FileTimes {
  return FILE_TIMES[system] ?? measured.linux;
}

const secondsOf = (file: string, { rest, files }: FileTimes): number => files[file] ?? rest;

/** Test files with the slowest first, and by name where they take the same, so every machine gets one order. */
export function slowestFirst(files: readonly string[], times: FileTimes): string[] {
  return files.toSorted((a, b) => secondsOf(b, times) - secondsOf(a, times) || (a < b ? -1 : Number(a > b)));
}

/** Divides test files into parts that take about the same time. Each file is in exactly one part. */
export function inParts(files: readonly string[], count: number, times: FileTimes): string[][] {
  const parts = Array.from({ length: count }, () => ({ seconds: 0, files: [] as string[] }));
  for (const file of slowestFirst(files, times)) {
    const shortest = parts.reduce((least, part) => (part.seconds < least.seconds ? part : least));
    shortest.seconds += secondsOf(file, times);
    shortest.files.push(file);
  }
  return parts.map((part) => part.files);
}

/** Makes `--shard` divide the files by measured time and not by number. Without it vitest keeps its own order. */
export class ByTime extends BaseSequencer {
  readonly #nameOf = ({ moduleId }: TestSpecification): string =>
    path.relative(this.ctx.config.root, moduleId).replaceAll(path.sep, '/');

  override shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard ?? { index: 1, count: 1 };
    const part = new Set(inParts(files.map(this.#nameOf), count, timesOn(process.platform))[index - 1]);
    return Promise.resolve(files.filter((file) => part.has(this.#nameOf(file))));
  }

  // The slowest first, or a part would end with one long file while the other workers wait.
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    if (!this.ctx.config.shard) return super.sort(files);
    const order = slowestFirst(files.map(this.#nameOf), timesOn(process.platform));
    return files.toSorted((a, b) => order.indexOf(this.#nameOf(a)) - order.indexOf(this.#nameOf(b)));
  }
}
