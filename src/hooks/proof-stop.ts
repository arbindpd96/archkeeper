import { launch } from './runtime/launch.js';
import { PROOF_POLICY } from './runtime/proof/policy.js';

// The logic loads behind a dynamic import, so a failure while loading it still lets Claude stop (ADR-0015).
process.exitCode = await launch(
  'proof-stop',
  async () => (await import('./runtime/proof/proof-stop.js')).proofStop,
  undefined,
  PROOF_POLICY,
);
