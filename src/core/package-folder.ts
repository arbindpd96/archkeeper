// The systems read a name in any case, and Windows also with dots or spaces behind it.
const ELSEWHERE = /^(?:[/\\~$`]|[a-z]:)|(?:^|[/\\])(?:\.\.|node_modules)[. ]*(?:[/\\]|$)/iu;

/**
 * Whether a folder may be one the check commands run in unasked (ADR-0023, limit 7): a path from the project's root
 * that stays inside the project and out of `node_modules`. In a file of its own, so a hook can import it cheaply.
 */
export function isPackageFolder(folder: string): boolean {
  return !ELSEWHERE.test(folder);
}
