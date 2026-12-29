const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

function ignore(): void {
  // Node.js ends the program at such a signal unless something listens for it.
}

/** Runs a step that waits for nothing to its end, also when the person presses Ctrl+C while it writes files. */
export function uninterrupted<Result>(step: () => Result): Result {
  for (const signal of SIGNALS) process.on(signal, ignore);
  try {
    return step();
  } finally {
    for (const signal of SIGNALS) process.off(signal, ignore);
  }
}
