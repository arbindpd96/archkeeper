import { BY_HAND } from '../doctor/check-traits.js';
import type { DoctorFinding } from '../doctor/finding.js';

/** The module that brings the skill with which Claude drafts fixes. */
export const DRAFTING_MODULE = 'doctor-fix';

/** Whether Claude may draft a fix for a finding: a problem in a Markdown file that nobody has to answer by hand. */
export function takesDraft({ id, severity, file }: DoctorFinding): boolean {
  const isInText = file !== null && /\.md$/i.test(file);
  return isInText && severity !== 'info' && id.startsWith('MEM-') && !BY_HAND.has(id);
}
