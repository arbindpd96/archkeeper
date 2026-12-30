import { launch } from './runtime/launch.js';

// The logic loads behind a dynamic import, so a failure while loading it still lets Claude stop (ADR-0015).
process.exitCode = await launch(
  'proof-stop',
  'open',
  async () => (await import('./runtime/proof/proof-stop.js')).proofStop,
);
