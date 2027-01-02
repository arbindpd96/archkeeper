import { realpathSync } from 'node:fs';
import { doctorView } from '../src/cli/doctor-view.js';
import { auditFindings } from '../src/core/doctor/audit/audit-checks.js';
import { checkContext } from '../src/core/doctor/check-context.js';
import type { DoctorFinding } from '../src/core/doctor/finding.js';
import type { MemoryView } from '../src/core/doctor/view.js';
import { line, withoutEstimate } from './doctor-projects.js';
import { realTemp } from './helpers.js';

/** The day the audit takes for today. */
const TODAY = '2026-12-29';

/** What the audit finds in a project folder, with an empty home folder elsewhere, but for the estimate of MEM-13. */
export function auditAt(dir: string, view?: MemoryView): DoctorFinding[] {
  const real = realpathSync.native(dir);
  const context = checkContext(view ?? doctorView(real, realTemp()));
  return withoutEstimate(auditFindings(context, { root: real, today: TODAY }));
}

/** {@link auditAt} for a project that has the kit, whose lock cannot be read. */
export function installedAt(dir: string): DoctorFinding[] {
  const real = realpathSync.native(dir);
  const context = checkContext(doctorView(real, realTemp()));
  const project = { root: real, today: TODAY, install: { lock: undefined } };
  return withoutEstimate(auditFindings(context, project));
}

/** What the audit finds in a temp folder with these files. */
export function auditIn(files: Record<string, string>): DoctorFinding[] {
  return auditAt(realTemp(files));
}

/** `id severity file:line` of each finding of the audit in a temp folder with these files. */
export function audited(files: Record<string, string>): string[] {
  return auditIn(files).map(line);
}
