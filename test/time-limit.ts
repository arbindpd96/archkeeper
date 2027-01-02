const SLOW_SYSTEM_FACTOR = 5;

/** A cap for {@link timeLimit}, below the 10 seconds after which a hook times out or a stand-in program ends by itself. */
export const UNDER_TEN_SECONDS = 9_000;

/**
 * Returns the most milliseconds a timed step may take: `ms` on Linux and five times as much elsewhere, up to `cap`.
 * CI's machines for the other systems can be several times slower.
 */
export function timeLimit(ms: number, cap = Infinity, platform: string = process.platform): number {
  return Math.min(platform === 'linux' ? ms : ms * SLOW_SYSTEM_FACTOR, cap);
}

/**
 * Returns the milliseconds of processor time this process has used, for timing a step that only computes.
 * Unlike the clock, it leaves out the wait while other test workers use the processors.
 * It misses the programs a step starts, so time such a step by the clock.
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

/** The most of the fixed work that one reading of a very long text may take. A reading in linear time takes far less. */
export const ONE_READING = 20;

/**
 * Returns how many times as long as a fixed piece of work a step computes.
 * A slow machine slows both, so unlike a time this grows only when the step itself gets slower.
 */
export function timesReference(step: () => void): number {
  const before = referenceTime();
  const start = processorTime();
  step();
  const took = processorTime() - start;
  // The machine may have slowed down on the way, so the work runs again and the slower run counts.
  return took / Math.max(before, referenceTime());
}
