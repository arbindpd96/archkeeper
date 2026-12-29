import { checkContext, type Draft } from '../check-context.js';
import type { DoctorFinding } from '../finding.js';
import { heuristicDrafts } from '../heuristics/heuristics.js';
import { memoryDrafts, settledFindings } from '../memory-checks.js';
import type { MemoryView } from '../view.js';
import { commandAudit } from './command-audit.js';
import { excludeAudit } from './exclude-audit.js';
import { auditImport } from './import-audit.js';
import { reachAudit } from './reach-audit.js';
import { ruleAudit } from './rule-audit.js';
import { textAudit } from './text-audit.js';

/**
 * Audits the memory files of a project without the kit: every check of `memoryFindings`, MEM-20 to MEM-29, MEM-31 and
 * the heuristics. No fix names a command of the kit, as none works there. `root` is the project's absolute path, and
 * `today` a date such as `2026-12-29`.
 */
export function auditFindings(view: MemoryView, root: string, today: string): DoctorFinding[] {
  const context = checkContext(view);
  const excludes = excludeAudit(context, root.replaceAll('\\', '/').replace(/\/$/, ''));
  // The audit has matched the patterns that this MEM-19 calls unmatched; one without a line is about a broken file.
  const isAnswered = ({ id, file, line }: Draft): boolean =>
    id === 'MEM-19' && line !== null && excludes.matched.has(file);
  return settledFindings(context, [
    ...memoryDrafts(context, { auditImport }).filter((draft) => !isAnswered(draft)),
    ...excludes.drafts,
    ...ruleAudit(context),
    ...textAudit(context),
    ...commandAudit(context),
    ...reachAudit(context),
    ...heuristicDrafts(context, today),
  ]);
}
