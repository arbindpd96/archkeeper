import { vi } from 'vitest';

const STARTERS = ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'];

/** `node:child_process` for `vi.mock`, with a spy on each function that starts a program; each still works. */
export function spiedPrograms(actual: object): object {
  const spied = Object.entries(actual)
    .filter(([name]) => STARTERS.includes(name))
    .map(([name, member]) => [name, vi.fn(member as () => unknown)]);
  return { ...actual, ...(Object.fromEntries(spied) as object) };
}

/** `node:fs` for `vi.mock`, with a spy on each of its functions; each still works. */
export function spiedFiles(actual: { readonly realpathSync: { readonly native: unknown } }): object {
  const spied = Object.entries(actual as Readonly<Record<string, unknown>>)
    .filter(([name, member]) => typeof member === 'function' && /^[a-z]/.test(name) && name !== 'default')
    .map(([name, member]) => [name, vi.fn(member as () => unknown)]);
  const { realpathSync } = actual;
  const native = vi.fn(realpathSync.native as () => unknown);
  const real = Object.assign(vi.fn(realpathSync as unknown as () => unknown), { native });
  return { ...actual, ...(Object.fromEntries(spied) as object), realpathSync: real };
}
