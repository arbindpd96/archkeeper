import { auditFindings } from '../core/doctor/audit/audit-checks.js';
import { checkContext } from '../core/doctor/check-context.js';
import type { DoctorFinding } from '../core/doctor/finding.js';
import { targetFinder } from '../core/doctor/import-target.js';
import { loads } from '../core/doctor/load-graph.js';
import type { MemoryView } from '../core/doctor/view.js';
import { draftProblem } from '../core/fix/draft-checks.js';
import type { Draft } from '../core/fix/draft-format.js';
import { editable, type FixProject } from '../core/fix/editable.js';
import { withLf } from '../core/fix/fix-blocks.js';
import { goneFindings } from '../core/fix/gone-findings.js';
import { applied } from '../core/fix/place.js';
import type { Lock } from '../core/lock.js';
import type { Session } from './context.js';
import { type DoctorMode, todayInUtc } from './doctor.js';
import { doctorView } from './doctor-view.js';
import { readProjectLock } from './install.js';
import { stateFolder } from './update-legacy.js';

/** What `doctor`'s memory checks say of a project now, and what they would say after one change. */
export interface FixAudit {
  readonly project: FixProject;
  readonly findings: readonly DoctorFinding[];
  /** The same project with another text in one file; nothing is written for it. */
  readonly withText: (file: string, text: string) => FixAudit;
}

/** The project's lock, or both sides of one that git left in conflict; none where there is no install. */
function locksOf({ context: { brand }, info }: Session, rootReal: string, mode: DoctorMode): readonly Lock[] {
  if (mode === 'audit') return [];
  const kit = { name: brand.npmName, version: info.version };
  const { read } = readProjectLock(rootReal, kit, stateFolder(rootReal, brand).reading);
  if (read === undefined) return [];
  return read.conflicted ? read.sides : [read.lock];
}

// A new text changes no name in the project, so the walk, which asks git about every folder, is the first view's.
function withText(view: MemoryView, walk: MemoryView['walk'], file: string, text: string): MemoryView {
  const bytes = new TextEncoder().encode(text);
  const isIt = (path: string): boolean => {
    const real = path === file ? undefined : view.real(path);
    return real === undefined || ('path' in real && real.path === file);
  };
  return {
    ...view,
    walk,
    size: (path) => (isIt(path) ? bytes.length : view.size(path)),
    bytes: (path) => (isIt(path) ? bytes : view.bytes(path)),
    read: (path) => (isIt(path) ? text : view.read(path)),
  };
}

/** Runs the memory checks on a project, for drafts to be judged by. It writes nothing. */
export function fixAudit(session: Session, rootReal: string, mode: DoctorMode): FixAudit {
  const { brand, home } = session.context;
  const locks = locksOf(session, rootReal, mode);
  const install = mode === 'install' ? { install: { lock: locks.length === 1 ? locks[0] : undefined } } : {};
  const checked = { root: rootReal, today: todayInUtc(), ungrouped: true, ...install };
  const auditOf = (view: MemoryView, texts: ReadonlyMap<string, string>): FixAudit => {
    const context = checkContext(view);
    const { certain, uncertain } = context.graph;
    return {
      project: {
        view,
        find: targetFinder(view),
        loads: (file) => loads(certain, file) || loads(uncertain, file),
        kitOwns: (file) => locks.some((lock) => lock.files.get(file)?.strategy === 'owned'),
        brand,
      },
      findings: auditFindings(context, checked),
      withText: (file, text) => {
        const changed = new Map([...texts, [file, text]]);
        // Git has 5 seconds in all for one view, so each pass takes a new one.
        const fresh = doctorView(rootReal, home);
        const next = [...changed].reduce(
          (base, [path, content]) => withText(base, view.walk, path, content),
          fresh,
        );
        return auditOf(next, changed);
      },
    };
  };
  return auditOf(doctorView(rootReal, home), new Map());
}

/** A draft that may be offered: the file's text and the project's audit with it, and the findings that go and come. */
export interface GoodDraft {
  readonly text: string;
  readonly after: string;
  readonly next: FixAudit;
  readonly answers: DoctorFinding;
  readonly causes: readonly DoctorFinding[];
}

// A draft would copy the secret, or the hidden text, into the kit's folder, and answers neither finding in full.
const BY_HAND: ReadonlyMap<string, string> = new Map([
  ['MEM-26', 'take the secret out by hand, and replace it where it was issued'],
  ['MEM-27', 'type the line again by hand, and see in git who added it'],
]);

// Checks whose lines stand far apart, so that a draft, which changes one place, may answer some of them.
const BY_LINE: ReadonlySet<string> = new Set(['MEM-32', 'MEM-37']);

/** The findings with the text of their lines, by which a line that only moved is known again. */
function linesFound(findings: readonly DoctorFinding[], text: string): string[] {
  const lines = withLf(text).split('\n');
  return findings.map(({ problem, line }) => `${problem}\n${lines[(line ?? 0) - 1] ?? ''}`);
}

function hasNewLine(before: readonly string[], after: readonly string[]): boolean {
  const known = [...before];
  return after.some((one) => {
    const at = known.indexOf(one);
    if (at !== -1) known.splice(at, 1);
    return at === -1;
  });
}

/** Why the findings a draft leaves of its check in its file do not answer it, or undefined when they do. */
function unanswered(
  { finding }: Draft,
  [text, before]: readonly [string, readonly DoctorFinding[]],
  [after, left]: readonly [string, readonly DoctorFinding[]],
): string | undefined {
  const isByLine = BY_LINE.has(finding);
  if (left.length >= before.length) {
    const lines = `, for ${String(left.length)} ${left.length === 1 ? 'line' : 'lines'}`;
    return `doctor would still report ${finding} there${isByLine ? lines : ''}`;
  }
  return isByLine && hasNewLine(linesFound(before, text), linesFound(left, after))
    ? `doctor would report ${finding} there for a new line`
    : undefined;
}

/** A draft that may be offered, or why not, as a whole clause such as "the draft changes nothing". */
export type Verdict = GoodDraft | { readonly problem: string };

/** Checks a draft on the text its file was just read with, and that it alone answers its finding. */
export function judgedOn(audit: FixAudit, draft: Draft, text: string): Verdict {
  const { project, findings } = audit;
  const { file, finding } = draft;
  const byHand = BY_HAND.get(finding);
  if (byHand !== undefined) return { problem: `${finding} takes no draft: ${byHand}` };
  const isIt = (one: DoctorFinding): boolean => one.id === finding && one.file === file;
  const refused = draftProblem(project, draft, text);
  if (refused !== undefined) return { problem: `the draft ${refused}` };
  const before = findings.filter(isIt);
  if (before.length === 0) return { problem: `doctor does not report ${finding} in that file` };
  const after = applied(text, draft) ?? text;
  const next = audit.withText(file, after);
  const problem = unanswered(draft, [text, before], [after, next.findings.filter(isIt)]);
  const answers = goneFindings(findings, next.findings).find(isIt);
  if (problem !== undefined || answers === undefined) {
    return { problem: problem ?? `doctor would still report ${finding} there` };
  }
  return { text, after, next, answers, causes: goneFindings(next.findings, findings) };
}

/** Checks a draft in full against the project as the audit met it (ADR-0019), its file included. */
export function judgedDraft(audit: FixAudit, draft: Draft): Verdict {
  const found = editable(audit.project, draft.file);
  return 'problem' in found ? { problem: `the file ${found.problem}` } : judgedOn(audit, draft, found.text);
}
