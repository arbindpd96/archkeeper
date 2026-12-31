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

/**
 * The milliseconds of processor time this process has used, for timing a step that only computes: unlike the clock,
 * it leaves out the wait while other test workers use the processors. It misses the programs a step starts, so a step
 * that waits for one is timed by the clock.
 */
export function processorTime(): number {
  const { user, system } = process.cpuUsage();
  return (user + system) / 1_000;
}

/** The processor time of a fixed piece of work, of the kind the kit does with untrusted text, but none of its code. */
function referenceTime(): number {
  const start = processorTime();
  const lines = Array.from({ length: 50_000 }, (_, index) => {
    let line = '';
    for (const character of `group.${String(index)}.a name of some length`) {
      line += /[\p{Z}\p{Cf}]/u.test(character) ? '?' : character;
    }
    return { index, line };
  });
  if (new Set(lines.map(({ line }) => line)).size !== lines.length) throw new Error('two lines are the same');
  return processorTime() - start;
}

/**
 * How many times as long as a fixed piece of work a step computes. A slow machine slows both, so unlike a time this
 * grows only when the step itself gets slower. The work runs before and after the step, and the slower run counts,
 * for a machine that slows down on the way.
 */
export function timesReference(step: () => void): number {
  const before = referenceTime();
  const start = processorTime();
  step();
  const took = processorTime() - start;
  return took / Math.max(before, referenceTime());
}
