// Every repeat is bounded, so a long message costs no backtracking.
const CLAIM =
  /\b(?:tests?|checks?|suite|specs?|build|lint|type ?check\w*|everything|it all)\b[^.!?\n]{0,40}\b(?:pass(?:es|ed|ing)?(?! (?:an?|the)\b)|succeed(?:s|ed)?|works?|green|clean)\b(?! only\b)|\b\d+\s+(?:tests?\s+)?passed\b/i;
const OF_TESTS = /\b(?:tests?|suite|specs?|\d+\s+passed)\b/i;
// A claim behind one of these is a wish, a condition or an order.
const ONLY_IF =
  /\b(?:if|once|when|until|unless|whether|how|should|please|will|would|may|might|make sure|ensure|verify|needs?|expect\w*|get|(?:check|confirm) that|that pass(?:es)?|to (?:check|confirm|see))\b/i;
// What limits a claim is an admission.
const BUT_NOT_ALL = /\b(?:except|most|some|apart from|other than)\b/i;
// Words that deny that something is wrong.
const ALL_IS_WELL =
  /\b(?:no|without|zero|0)\s{1,3}(?:\w{1,20}\s{1,3})?(?:errors?|failures?|warnings?|problems?|issues?)\b|\b0\s{1,3}fail(?:ed|ing)?\b|\bno longer (?:fail\w*|broken)\b|\bnothing (?:is|was) broken\b/gi;
const DENIAL = /\b(?:not|never|no|none|cannot|\w{1,10}n't)\b/i;
const GOOD_END =
  /\b(?:pass\w*|succeed\w*|works?|working|green|clean|compiles?|fixed|solved|done|finished)\b/i;
const LOOKED_AT = /\b(?:run|ran|running|checked|tested|verified)\b/i;
const UNCHECKED = /\b(?:untested|unverified)\b/i;
// `failed` right before another noun, as in "failed logins", speaks of the code.
const FAILS =
  /\b(?:fails?|broken|\d+ failures?|fail(?:ed|ing)(?! (?!(?:tests?|checks?|builds?|specs?|again|with|in|on|at|for|because|due|after|when|to|too|here|now|yet)\b)\w))\b/i;
const MENDED = /\b(?:fix(?:ed|es)?|repaired|resolved|solved|(?:was|were|been) failing|previously)\b/i;
const NOT_RUN = /^[^\p{L}\r\n]{0,20}what i ran\b[^\r\n]{0,300}\bnot run\b/imu;

// One statement each, so that a "no" beside a claim does not count against it.
function partsOf(message: string): string[] {
  const text = message
    .replaceAll('’', "'")
    .replace(ALL_IS_WELL, '')
    .replace(/\ball but\b/gi, 'most');
  const told = text.split(/(?<=[.!?\n])/).filter((sentence) => !sentence.endsWith('?'));
  return told.join('').split(/[.!?\n;,]|\b(?:and|but|though|although|while)\b/i);
}

function isClaim(part: string): boolean {
  const found = CLAIM.exec(part);
  return found !== null && !DENIAL.test(part) && !ONLY_IF.test(part.slice(0, found.index + found[0].length));
}

const saysBad = (part: string): boolean =>
  (BUT_NOT_ALL.test(part) && CLAIM.test(part)) ||
  (DENIAL.test(part) ? GOOD_END.test(part) : FAILS.test(part) && !MENDED.test(part));

/** Whether the message says that a check passes or that the work works, and nowhere that something still fails. */
export function claimsPass(message: string): boolean {
  const parts = partsOf(message);
  return parts.some(isClaim) && !parts.some(saysBad);
}

/** Whether what the message says to pass is the tests. */
export function claimsTests(message: string): boolean {
  return partsOf(message).some((part) => isClaim(part) && OF_TESTS.test(part));
}

/** Whether the message says anywhere that something still fails or was not run. */
export function admitsFailure(message: string): boolean {
  return partsOf(message).some(
    (part) => saysBad(part) || UNCHECKED.test(part) || (DENIAL.test(part) && LOOKED_AT.test(part)),
  );
}

/** Whether the report's line "What I ran" says "not run". */
export function saysNotRun(message: string): boolean {
  return NOT_RUN.test(message);
}
