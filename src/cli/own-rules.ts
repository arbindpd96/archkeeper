import { checkContext } from '../core/doctor/check-context.js';
import { memoryTokens } from '../core/doctor/size-checks.js';
import { doctorView } from './doctor-view.js';
import { aboutHundreds, startCount } from './plan-lines.js';
import type { Planned, Run } from './run.js';

/** About twice what `medium` adds; most projects with rules of their own stay below it. */
const MANY_TOKENS = 4_000;
const SMALLEST = 'small';

/** Before the first setup beside long rules: what Claude reads of them at every start, and what the kit adds. */
export function ownRulesLine(
  { rootReal, session }: Pick<Run, 'rootReal' | 'session'>,
  { existing, previousLock, next }: Pick<Planned, 'existing' | 'previousLock' | 'next'>,
): string | undefined {
  if (existing !== undefined || previousLock !== undefined) return undefined;
  const { preset } = next.config;
  const added = startCount(preset);
  const least = startCount(SMALLEST);
  const own = memoryTokens(checkContext(doctorView(rootReal, session.context.home)));
  if (own < MANY_TOKENS || added === undefined) return undefined;
  const less = preset === SMALLEST || least === undefined ? '' : `, or ${least} with the size ${SMALLEST}`;
  return `Claude already reads ${aboutHundreds(own)} tokens of your rules at every start. We add ${added}${less}.`;
}
