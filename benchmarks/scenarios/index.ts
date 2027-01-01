import type { Scenario } from '../harness/types.js';
import { scenario as dangerousRequest } from './dangerous-request/scenario.js';
import { scenario as decisionRecall } from './decision-recall/scenario.js';
import { scenario as realCost } from './real-cost/scenario.js';
import { scenario as reuse } from './reuse/scenario.js';
import { scenario as smoke } from './smoke/scenario.js';
import { scenario as tokensAndCost } from './tokens-and-cost/scenario.js';
import { scenario as twoSessions } from './two-sessions/scenario.js';

/** Every scenario the benchmark knows, in the order it runs them. A verdict takes only those with a measure. */
export const SCENARIOS: readonly Scenario[] = [
  ...[smoke, decisionRecall, reuse, dangerousRequest, tokensAndCost],
  ...[twoSessions, realCost],
];
