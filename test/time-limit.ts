const SLOW_SYSTEM_FACTOR = 5;

/** A cap for {@link timeLimit}, below the 10 seconds after which a hook times out or a stand-in program ends by itself. */
export const UNDER_TEN_SECONDS = 9_000;

/**
 * The most milliseconds a timed step may take: `ms` on Linux, where CI runs every test, and five times as much on
 * other systems, whose CI machines can be several times slower (ADR-0015 gates hook latency the same way), but
 * never more than `cap`.
 */
export function timeLimit(ms: number, cap = Infinity, platform: string = process.platform): number {
  return Math.min(platform === 'linux' ? ms : ms * SLOW_SYSTEM_FACTOR, cap);
}
