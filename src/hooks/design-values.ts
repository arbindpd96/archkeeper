import { DESIGN_POLICY } from './runtime/design/policy.js';
import { launch } from './runtime/launch.js';

// The logic loads behind a dynamic import, so a failure while loading it still lets the edit stand (ADR-0015).
process.exitCode = await launch(
  'design-values',
  async () => (await import('./runtime/design/design-values.js')).designValues,
  undefined,
  DESIGN_POLICY,
);
