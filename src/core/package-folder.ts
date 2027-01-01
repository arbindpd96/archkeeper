// The systems read a name in any case, and Windows also with dots or spaces behind it.
const ELSEWHERE = /^(?:[/\\~$`]|[a-z]:)|(?:^|[/\\])(?:\.\.|node_modules)[. ]*(?:[/\\]|$)/iu;

/**
 * Whether the check commands may run unasked in a folder (ADR-0023, limit 7).
 * It is a path from the project's root that stays inside the project and out of `node_modules`.
 * This has a file of its own, so a hook can import it cheaply.
 */
export function isPackageFolder(folder: string): boolean {
  return !ELSEWHERE.test(folder);
}
