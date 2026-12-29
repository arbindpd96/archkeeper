import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  bestMatch,
  corpusFunctions,
  describeBest,
  replay,
  seedMarkers,
  sourceFiles,
} from './duplicates-corpus.js';
import { REPO_ROOT } from './helpers.js';

const TUNING = path.join(REPO_ROOT, 'test/fixtures/duplicates/tuning');

describe('tuning', () => {
  it.each(['ts', 'py'])('seeds %s', (extension) => {
    const existing = corpusFunctions(path.join(TUNING, `existing.${extension}`));
    const written = path.join(TUNING, `written.${extension}`);
    const markers = seedMarkers(written);
    const lines = corpusFunctions(written).map((code) => {
      const best = bestMatch(code, existing);
      const wanted = markers.get(code.code.name);
      const right = wanted === undefined ? !best.reported : best.reported && best.match?.code.name === wanted;
      return `${right ? 'ok   ' : 'WRONG'} ${describeBest(best)}`;
    });
    process.stdout.write(`${lines.join('\n')}\n`);
    expect(lines.length).toBeGreaterThan(0);
  });

  it('this repository', () => {
    const all = sourceFiles(path.join(REPO_ROOT, 'src'), /\.ts$/).flatMap(corpusFunctions);
    const started = performance.now();
    const reported = replay(all);
    const took = Math.round(performance.now() - started);
    process.stdout.write(
      `${String(all.length)} functions, ${String(reported.length)} reported in ${String(took)} ms\n`,
    );
    process.stdout.write(`${reported.map(describeBest).join('\n')}\n`);
  });
});
