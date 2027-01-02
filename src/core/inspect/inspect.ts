import type { CodingAgent } from '../agents.js';
import { addClaudeFolders } from './claude-folder.js';
import { addHiddenText } from './hidden-findings.js';
import type { KitHooks } from './kit-hooks.js';
import { INSPECT_LIMITS, type InspectLimits } from './limits.js';
import { findingTally, type Listing } from './listing.js';
import { addMcpFindings } from './mcp-findings.js';
import { addOtherAgents, agentFolders } from './other-agents.js';
import { addSettingsFindings } from './settings-findings.js';
import { addSkillFindings } from './skill-findings.js';
import { type InspectView, notCheckedProblem } from './view.js';

/** The day whose documentation of Claude Code the tables of known names follow (ADR-0020, R10). */
export const DOCS_DATE = '2026-12-29';

/** Everything in a folder that would run, be allowed or be sent, and every place that was not checked (ADR-0020). */
export function inspectFolder(
  view: InspectView,
  kit: KitHooks,
  agents: readonly CodingAgent[],
  limits: InspectLimits = INSPECT_LIMITS,
): Listing {
  const tally = findingTally(limits.listed, agentFolders(agents));
  const isClear = addSettingsFindings(view, tally, kit);
  addMcpFindings(view, tally);
  addSkillFindings(view, tally, isClear ? kit.skills : undefined);
  addClaudeFolders(view, tally);
  addOtherAgents(view, tally, agents);
  addHiddenText(view, tally);
  for (const { file, reason } of view.notChecked()) {
    tally.skip({ file, line: null, reason, problem: notCheckedProblem(reason, limits) });
  }
  return tally.listing();
}
