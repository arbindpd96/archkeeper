// A new check of what the words of a text suggest goes into `heuristics/`, and any other one into this folder.
import type { Lock } from '../../lock.js';
import type { CheckContext, Draft } from '../check-context.js';
import { withoutConflictCommands } from '../conflict-checks.js';
import type { DoctorFinding } from '../finding.js';
import { heuristicDrafts } from '../heuristics/heuristics.js';
import { withKitFix } from '../kit-fix.js';
import { memoryDrafts, settledFindings } from '../memory-checks.js';
import { commandAudit } from './command-audit.js';
import { excludeAudit } from './exclude-audit.js';
import { auditImport } from './import-audit.js';
import { reachAudit } from './reach-audit.js';
import { ruleAudit } from './rule-audit.js';
import { textAudit } from './text-audit.js';

/** The project whose memory files are checked. */
export interface AuditedProject {
  /** Its absolute path. */
  readonly root: string;
  /** A date such as `2026-12-29`. */
  readonly today: string;
  /** Set where the kit is installed, with its lock if one can be read. */
  readonly install?: { readonly lock: Lock | undefined };
  /** Whether each line of a group is a finding of its own, which only a guided fix asks for. */
  readonly ungrouped?: boolean;
}

/** The draft in a group with no other, so that nothing is counted into it. */
function alone(draft: Draft, index: number): Draft {
  return draft.group === undefined ? draft : { ...draft, group: { ...draft.group, key: String(index) } };
}

/**
 * Checks the memory files Claude Code loads in a project and the files they import (#42), the same with and without the
 * kit: MEM-01 to MEM-29, MEM-31 and the heuristics. The findings come by file, line and check. An install only changes
 * the fix for text the kit wrote; without one no fix names a command of the kit, as none works there.
 */
export function auditFindings(
  context: CheckContext,
  { root, today, install, ungrouped = false }: AuditedProject,
): DoctorFinding[] {
  const excludes = excludeAudit(context, root.replaceAll('\\', '/').replace(/\/$/, ''));
  // The audit has matched the patterns that this MEM-19 calls unmatched; one without a line is about a broken file.
  const isAnswered = ({ id, file, line }: Draft): boolean =>
    id === 'MEM-19' && line !== null && excludes.matched.has(file);
  const drafts = withoutConflictCommands(context, [
    ...memoryDrafts(context, { lock: install?.lock, auditImport }).filter((draft) => !isAnswered(draft)),
    ...excludes.drafts,
    ...ruleAudit(context),
    ...textAudit(context),
    ...commandAudit(context),
    ...reachAudit(context),
    ...heuristicDrafts(context, today).map((draft, index) => (ungrouped ? alone(draft, index) : draft)),
  ]);
  return settledFindings(
    context,
    install === undefined ? drafts : drafts.map((draft) => withKitFix(context, draft, install.lock)),
  );
}
