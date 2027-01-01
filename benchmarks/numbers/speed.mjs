import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { cellOf, scriptTable } from './script-table.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const GUARD = path.join('dist', 'hooks', 'guard-bash.mjs');
const RUNS = 20;

const milliseconds = (cell) => Number.parseFloat(cell);

/** The middle one of the times Node.js takes to start and do nothing. */
function nodeStart() {
  const times = Array.from({ length: RUNS + 1 }, () => {
    const started = performance.now();
    const { status } = spawnSync(process.execPath, ['-e', ''], { stdio: 'ignore' });
    if (status !== 0) throw new Error(`node -e "" ended with ${status}`);
    return performance.now() - started;
  });
  // The first start only warms the disk cache, as the speed script does for each hook.
  const sorted = times.slice(1).sort((a, b) => a - b);
  return Number(sorted[Math.ceil(RUNS / 2) - 1].toFixed(1));
}

/** Times the guard that reads a command, with `scripts/hook-latency.mjs`, and Node.js alone. Run it by itself. */
export async function speed(warn) {
  // The script times every hook it finds, so it gets a folder with this one.
  const root = mkdtempSync(path.join(tmpdir(), 'bench-speed-'));
  try {
    mkdirSync(path.join(root, 'dist', 'hooks'), { recursive: true });
    for (const file of [GUARD, 'budgets.json']) copyFileSync(path.join(ROOT, file), path.join(root, file));
    const args = [root, '--runs', String(RUNS)];
    const rows = await scriptTable('hook-latency.mjs', { args, cwd: ROOT, warn });
    const time = (column) => milliseconds(cellOf(rows, ['Hook', 'guard-bash'], column));
    return [
      { id: 'guard.p50Ms', value: time('p50'), unit: 'ms', exact: false },
      { id: 'guard.p95Ms', value: time('p95'), unit: 'ms', exact: false },
      { id: 'node.startMs', value: nodeStart(), unit: 'ms', exact: false },
    ];
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
}
