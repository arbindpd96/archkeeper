import type { Brand } from '../core/brand.js';
import { STEP_LOST } from '../core/doctor/check-traits.js';
import type { Found } from '../core/doctor/install.js';
import { COMPACTION_STATE, readCompactions } from '../hooks/runtime/memory/compaction.js';

/** MEM-41: compactions whose summary no longer held the next step of the active feature. */
export function compactionFindings(rootReal: string, brand: Brand): Found[] {
  const { kept, lost } = readCompactions(rootReal, brand);
  if (lost === 0) return [];
  const all = kept + lost;
  return [
    {
      id: STEP_LOST,
      severity: 'info',
      file: `${brand.stateDir}/local/${COMPACTION_STATE}`,
      line: null,
      problem: `the next step was lost in ${String(lost)} of ${String(all)} compaction${all === 1 ? '' : 's'} on this computer.`,
      why: 'after a compaction Claude works from the summary. The start hook gives it the saved step again, so nothing is broken.',
      fix: 'nothing is required. If the saved step was out of date, save the progress more often.',
    },
  ];
}
