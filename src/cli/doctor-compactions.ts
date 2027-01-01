import type { Brand } from '../core/brand.js';
import type { Found } from '../core/doctor/install.js';
import { COMPACTION_STATE, readCompactions } from '../hooks/runtime/memory/compaction.js';

/** The check whose finding counts what happened on this computer. */
export const STEP_LOST = 'MEM-41';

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
      why: 'Claude goes on from the summary, and a saved step that is out of date is lost too.',
      fix: 'nothing is required; save the progress before a compaction, so that the next step in MEMORY.md is current.',
    },
  ];
}
