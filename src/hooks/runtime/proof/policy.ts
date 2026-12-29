import type { FailurePolicy } from '../launch.js';

/**
 * proof-stop's failure policy (ADR-0015). It sits here, not in FAILURE_POLICY, because every bundle holds that table
 * and format-on-edit's has no room for another line in its budget (ADR-0017).
 */
export const PROOF_POLICY: Readonly<Record<string, FailurePolicy>> = { 'proof-stop': 'open' };
