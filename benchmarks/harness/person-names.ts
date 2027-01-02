// Addresses on names that nobody can own stay, since a project's own examples use them.
const ADDRESS =
  /[\w.%+-]+@(?!(?:[\w-]+\.)*(?:example\.(?:com|net|org)|example|test|invalid)\b)(?:[\w-]+\.)+[A-Za-z]{2,}/g;
const UUID = /\b[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}\b/gi;
const NUMBERED = /\b(?:req|org|user|acct|session)_[A-Za-z\d]{8,}\b/g;
const RESET_ZONE = /(\b[Rr]esets?\b[^()\n]{1,40})\((?:[A-Z][\w+-]*(?:\/[\w+-]+)+|UTC)\)/g;

/** Puts a plain name such as `<address>` in place of what can lead to the person whose account pays. */
export const withoutPerson = (text: string): string =>
  text
    .replace(ADDRESS, '<address>')
    .replace(UUID, '<id>')
    .replace(NUMBERED, '<id>')
    .replace(RESET_ZONE, '$1(<time zone>)');

const SUBJECTS: readonly (readonly [string, RegExp])[] = [
  ['the sign-in', /\b(?:oauth|authenticat\w*|unauthori[sz]ed|log ?in|api key|40[13])\b/i],
  ['a limit of the account', /\b(?:limits?|credits?|quota|billing|429)\b/i],
  ['the network', /\b(?:network|fetch failed|timed out|E(?:CONN\w+|NOTFOUND|TIMEDOUT))\b/i],
  ['the model', /\bmodels?\b/i],
  ['an option', /\b(?:unknown|invalid) (?:option|argument)\b/i],
];

/** Says what an error of Claude Code is about, without a word of it: the log is public, and an error can name the account. */
export function subjectOf(error: string): string {
  const found = SUBJECTS.filter(([, words]) => words.test(error)).map(([subject]) => subject);
  return found.length === 0 ? 'something we have no name for' : found.join(' and ');
}
