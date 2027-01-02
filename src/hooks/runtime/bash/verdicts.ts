/** What a guard rule decides about a command: deny it, or ask the user, with the reason Claude sees. */
export interface Verdict {
  readonly decision: 'deny' | 'ask';
  readonly reason: string;
}

/** A verdict that blocks the command. */
export function deny(reason: string): Verdict {
  return Object.freeze({ decision: 'deny', reason });
}

/** A verdict that asks the user to confirm the command, for a reason written as a full sentence. */
export function ask(reason: string): Verdict {
  return Object.freeze({ decision: 'ask', reason: `${reason} Confirm with the user.` });
}

/** Asks before a git command that throws away uncommitted or unmerged work. */
export const DISCARDS_WORK = ask('This discards work irreversibly.');
/** Asks when a value decided at run time could make a command a forbidden one. */
export const UNCHECKED = ask('A variable or command output decides what this command does.');

/** Denies `setting`, which turns the project's checks off. */
export const skipsGates = (setting: string): Verdict =>
  deny(`${setting} skips the quality gates. Fix the failing check instead.`);

/** The verdict to report from several rules: the first deny, else the first ask, else null. */
export function strictest(verdicts: readonly (Verdict | null)[]): Verdict | null {
  const found = verdicts.filter((verdict): verdict is Verdict => verdict !== null);
  return found.find((verdict) => verdict.decision === 'deny') ?? found[0] ?? null;
}
