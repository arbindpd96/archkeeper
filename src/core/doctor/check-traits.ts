// What a check is like beyond its own finding. A new check that has one of these traits goes into its set.

/** The warnings that weigh as much as an error: a private file imported, a likely secret and hidden characters. */
export const UNSAFE: ReadonlySet<string> = new Set(['MEM-21', 'MEM-26', 'MEM-27']);

/** The note that doctor could not check something. */
export const NOT_CHECKED = 'MEM-19';

/** The checks of files that doctor may have read although Claude Code does not load them. */
export const NOT_LOADED: ReadonlySet<string> = new Set(['MEM-09', 'MEM-25']);

/** The checks whose errors and warnings mean that Claude does not get a file, or the imports in it. */
export const LOST: ReadonlySet<string> = new Set([...NOT_LOADED, 'MEM-04', 'MEM-08', 'MEM-11', 'MEM-23']);

/** The warnings about notes that only the kit sends Claude to, so the score, the same without the kit, leaves them out. */
export const NOT_SCORED: ReadonlySet<string> = new Set(['MEM-39']);

/** The checks of the scripts and commands that a line names. */
export const COMMAND_CHECKS: ReadonlySet<string> = new Set(['MEM-16', 'MEM-17', 'MEM-28', 'MEM-29']);

/** The checks that take no draft, which would copy the secret or the hidden text, each with what to do instead. */
export const BY_HAND: ReadonlyMap<string, string> = new Map([
  ['MEM-26', 'take the secret out by hand, and replace it where it was issued'],
  ['MEM-27', 'type the line again by hand, and see in git who added it'],
]);

/** The checks whose lines stand far apart, so that a draft, which changes one place, may answer some of them. */
export const BY_LINE: ReadonlySet<string> = new Set(['MEM-32', 'MEM-37']);

/** The warning about a memory file of too many lines. */
export const TOO_LONG = 'MEM-12';

/** The estimate of what the memory files load. */
export const SIZE_NOTE = 'MEM-13';

/** The note that the stop check runs nothing here, since nobody agreed to its command on this computer. */
export const STOP_CHECK_OFF = 'INS-17';

/** The note that counts the compactions on this computer that lost the next step. */
export const STEP_LOST = 'MEM-41';

/** What `--live` saw: whether the installed Claude Code called the kit's hooks. */
export const LIVE = 'INS-23';

/** The checks about this computer, though the files their findings name are the team's. */
export const HERE_ONLY: ReadonlySet<string> = new Set(['INS-16', STOP_CHECK_OFF, STEP_LOST]);
