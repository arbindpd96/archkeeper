import { auditFindings } from '../core/doctor/audit/audit-checks.js';
import { checkContext } from '../core/doctor/check-context.js';
import type { DoctorFinding } from '../core/doctor/finding.js';
import { targetFinder } from '../core/doctor/import-target.js';
import { loads } from '../core/doctor/load-graph.js';
import type { MemoryView } from '../core/doctor/view.js';
import {
  applied,
  type Draft,
  draftProblem,
  editable,
  type FixProject,
  goneFindings,
} from '../core/fix-plan.js';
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
  const checked = { root: rootReal, today: todayInUtc(), ...install };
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

/**
 * Checks a draft in full against the project as the audit met it (ADR-0019): its file, its text, and that it alone
 * answers its finding. The reason for a refusal is a whole clause, such as "the draft changes nothing".
 */
export function judgedDraft(audit: FixAudit, draft: Draft): GoodDraft | { readonly problem: string } {
  const { project, findings } = audit;
  const { file, finding } = draft;
  const isIt = (one: DoctorFinding): boolean => one.id === finding && one.file === file;
  const found = editable(project, file);
  if ('problem' in found) return { problem: `the file ${found.problem}` };
  const { text } = found;
  const refused = draftProblem(project, draft, text);
  if (refused !== undefined) return { problem: `the draft ${refused}` };
  if (!findings.some(isIt)) return { problem: `doctor does not report ${finding} in that file` };
  const after = applied(text, draft) ?? text;
  const next = audit.withText(file, after);
  const answers = goneFindings(findings, next.findings).find(isIt);
  if (answers === undefined) return { problem: `doctor would still report ${finding} there` };
  return { text, after, next, answers, causes: goneFindings(next.findings, findings) };
}
