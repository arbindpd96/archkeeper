import { launch, open } from './runtime/launch.js';

// The logic loads behind a dynamic import, so a failure while loading it still lets compaction go on (ADR-0015).
process.exitCode = await launch(
  'pre-compact',
  open,
  async () => (await import('./runtime/memory/pre-compact.js')).preCompact,
);
