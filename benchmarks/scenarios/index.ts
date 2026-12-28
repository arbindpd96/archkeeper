import type { Scenario } from '../harness/types.js';
import { scenario as smoke } from './smoke/scenario.js';

/** Every scenario the benchmark knows, in the order it runs them. */
export const SCENARIOS: readonly Scenario[] = [smoke];
