import type { FailurePolicy } from '../launch.js';

/** design-values' failure policy (ADR-0015), beside FAILURE_POLICY for the reason PROOF_POLICY gives. */
export const DESIGN_POLICY: Readonly<Record<string, FailurePolicy>> = { 'design-values': 'open' };
