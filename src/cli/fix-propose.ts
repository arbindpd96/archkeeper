import { UsageError } from '../core/errors.js';
import { applied, type Draft, draftProblem, type StoredDraft } from '../core/fix-plan.js';
import { exactHash } from '../core/hash.js';
import { quoted } from '../core/text.js';
import { assertRealStateFolders, ensureLocalFolder } from './backup.js';
import type { Session } from './context.js';
import { modeFor } from './doctor.js';
import { type FixAudit, fixAudit, type GoodDraft, judgedDraft } from './fix-audit.js';
import { assertProposal, proposedDrafts, removeProposal, storeDrafts } from './fix-store.js';
import { reporterFor } from './init-report.js';
import { projectRoot } from './project-root.js';

const COMMAND = 'fix propose';

/** Refuses the global flags that answer a question or print JSON, which no `fix` command takes (ADR-0019). */
export function refuseGlobalAnswers(session: Session, command: string): void {
  const { yes, json } = session.flags();
  const flag = yes === true ? '--yes' : json === true ? '--json' : undefined;
  if (flag === undefined) return;
  const problem = `cannot be used with ${command}`;
  throw new UsageError({ file: flag, location: '', problem, hint: `run ${command} without it` });
}

interface Judged {
  readonly draft: Draft;
  readonly verdict: GoodDraft | { readonly problem: string };
}

// Two drafts of one file that pass alone may make a secret, a marker or an import together, so each has to pass again on
// the text that the good ones before it leave.
function judgedInTurn(audit: FixAudit, drafts: readonly Draft[]): Judged[] {
  const texts = new Map<string, string>();
  return drafts.map((draft) => {
    const verdict = judgedDraft(audit, draft);
    if ('problem' in verdict) return { draft, verdict };
    const text = texts.get(draft.file) ?? verdict.text;
    const problem = draftProblem(audit.project, draft, text);
    if (problem !== undefined) {
      return { draft, verdict: { problem: `after the drafts above, the draft ${problem}` } };
    }
    texts.set(draft.file, applied(text, draft) ?? text);
    return { draft, verdict };
  });
}

function storable({ draft, verdict }: Judged): Omit<StoredDraft, 'draftVersion'>[] {
  if ('problem' in verdict) return [];
  // The text was decoded strictly and with its byte-order mark, so it has the hash of the file's exact bytes.
  return [{ ...draft, baseHash: exactHash(verdict.text) }];
}

function report(session: Session, judged: readonly Judged[], stored: number): void {
  const { output, brand } = session.context;
  const { say, paint } = reporterFor(output, false);
  for (const { draft, verdict } of judged) {
    const what = `${quoted(draft.file)} ${draft.finding}`;
    if ('problem' in verdict) say(`${paint('red', 'refused')}  ${what}: ${verdict.problem}`);
    else say(`${paint('green', 'stored')}   ${what}`);
  }
  say();
  say(
    stored === 0
      ? 'No draft was stored.'
      : `Nothing is changed yet. Run npx ${brand.npmName} fix in your own terminal to see each change and decide.`,
  );
}

/**
 * `fix propose` (ADR-0019): checks each draft of the proposal an agent wrote, stores the good ones for `fix`, deletes
 * the proposal and says what it refused and why. It writes only in the state folder's `local/`, whose ignore file it
 * makes first. Exits 0 when all were stored and 2 when it refused some.
 */
export function runFixPropose(session: Session): number {
  refuseGlobalAnswers(session, COMMAND);
  const { context } = session;
  const { brand } = context;
  const [, rootReal] = projectRoot(context, session.flags().cwd, COMMAND);
  assertRealStateFolders(rootReal, brand);
  assertProposal(rootReal, brand);
  ensureLocalFolder(rootReal, brand);
  const mode = modeFor(session, rootReal, COMMAND);
  const drafts = proposedDrafts(rootReal, brand);
  const audit = fixAudit(session, rootReal, mode);
  const judged = judgedInTurn(audit, drafts);
  const good = judged.flatMap(storable);
  if (good.length > 0) storeDrafts(rootReal, brand, good);
  removeProposal(rootReal, brand);
  report(session, judged, good.length);
  return good.length === judged.length ? 0 : 2;
}
