import * as childProcess from 'node:child_process';
import dns from 'node:dns';
import net from 'node:net';
import { vi } from 'vitest';

/**
 * The `node:child_process` functions that were called, whatever module called them. Only for a test file that mocks
 * the module with spies: without them nothing is ever counted.
 */
export function programsStarted(): string[] {
  return Object.entries(childProcess)
    .filter(([, member]) => vi.isMockFunction(member) && member.mock.calls.length > 0)
    .map(([name]) => name);
}

/** Spies that throw on any connection, name lookup or fetch, so a test can count them. */
export function refusingNetwork(): readonly { mock: { calls: unknown[] } }[] {
  const refuse = (): never => {
    throw new Error('network');
  };
  const fetch = vi.fn(refuse);
  vi.stubGlobal('fetch', fetch);
  return [
    vi.spyOn(net.Socket.prototype, 'connect').mockImplementation(refuse),
    vi.spyOn(dns, 'lookup').mockImplementation(refuse),
    fetch,
  ];
}
