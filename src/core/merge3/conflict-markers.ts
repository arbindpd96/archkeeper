/** The line that opens a git conflict, before our side, without its line end. */
export const GIT_OURS = /^<{7}(?: |$)/;
/** The line before a conflict's common ancestor, which only git's diff3 styles write. */
export const GIT_BASE = /^\|{7}(?: |$)/;
/** The line between a conflict's sides; on its own it may as well underline a Markdown heading. */
export const GIT_THEIRS = /^={7}$/;
/** The line that ends a git conflict. */
export const GIT_END = /^>{7}(?: |$)/;
