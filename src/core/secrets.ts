// A pattern with an unbounded run starts at a lookbehind, so each run is tried once and a scan stays linear (ADR-0015).
// The entries are pairs to keep the hook bundles small (ADR-0017).
const SECRET_PATTERNS: readonly (readonly [name: string, pattern: RegExp])[] = [
  ['AWS access key', /\b(AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['AWS secret key', /aws_secret_access_key\s*[=:]\s*['"]?[A-Za-z0-9/+=]{40}/i],
  ['GitHub token', /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})/],
  ['Anthropic API key', /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ['OpenAI API key', /\bsk-(proj-)?[A-Za-z0-9_-]{32,}/],
  ['Slack token', /\b(xox[abprs]-[A-Za-z0-9-]{10,}|xapp-\d-[A-Za-z0-9-]{10,})/],
  // `^[^]*` says that it may stand anywhere: code scanning takes a bare address for a check of a whole URL.
  ['Slack webhook', /^[^]*https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/]{20,}/],
  ['Stripe secret', /\b([sr]k_live_[0-9a-zA-Z]{24,}|whsec_[A-Za-z0-9]{24,})/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}/],
  ['npm token', /\bnpm_[A-Za-z0-9]{36}|_authToken\s*=\s*[^\s$]{8,}/],
  ['private key', /-----BEGIN ([A-Z]+ )*PRIVATE KEY( BLOCK)?-----/],
  ['JWT', /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  [
    'credentialed URL',
    /(?<![a-z0-9+.-])[a-z][a-z0-9+.-]{0,31}:\/\/[^\s:/@]+:(?![$<{]|(password|pass|secret|changeme)@)[^\s@/]{3,}@/i,
  ],
];

const ASSIGNED_SECRET = 'high-entropy value assigned to a key, secret, token or password';

// It starts only where a name starts and ends at the first character of no token, which keeps the scan linear.
const ASSIGNMENT = /(?<![\w-])([A-Za-z_][\w-]*)["']?\s*(?::=|[=:])\s*["']?([A-Za-z0-9+/=_-]+)(\(?)/g;
const SECRET_NAME = /[A-Za-z0-9][_-](?:KEY|SECRET|TOKEN)$|PASSWORD$/i;
// Names such as apiKey and clientSecret. A public key is meant to be read by everybody.
const CAMEL_CASE_SECRET_NAME = /[a-z\d](?:(?<!ublic)Key|Secret|Token)$/;
// Behind a name such as cacheKey stand words and short numbers, as in user-settings-v2, or a call.
const WORDS = /^[/_-]*(?:[A-Za-z]+\d{0,2}|\d{1,4})(?:[/_-]+(?:[A-Za-z]+\d{0,2}|\d{1,4}))+[/_-]*$/;
const PLACEHOLDER_WORD =
  /example|sample|placeholder|dummy|fake|test|your|change|replace|redacted|insert|here|xxxx/i;
const HEX = /^[0-9a-f]+$/i;

function bitsPerCharacter(value: string): number {
  const counts = new Map<string, number>();
  for (const character of value) counts.set(character, (counts.get(character) ?? 0) + 1);
  let bits = 0;
  for (const count of counts.values()) bits -= (count / value.length) * Math.log2(count / value.length);
  return bits;
}

// Hex keys draw on 16 symbols, so they need more length and less entropy per character than other keys.
function looksRandom(value: string): boolean {
  if (!/[A-Za-z]/.test(value) || !/\d/.test(value) || PLACEHOLDER_WORD.test(value)) return false;
  return HEX.test(value)
    ? value.length >= 32 && bitsPerCharacter(value) >= 3
    : value.length >= 20 && bitsPerCharacter(value) >= 3.5;
}

const isCamelCaseSecret = (name: string, value: string, call: string): boolean =>
  CAMEL_CASE_SECRET_NAME.test(name) && call === '' && !WORDS.test(value);

function hasAssignedSecret(line: string): boolean {
  for (const [, name = '', value = '', call = ''] of line.matchAll(ASSIGNMENT)) {
    if ((SECRET_NAME.test(name) || isCamelCaseSecret(name, value, call)) && looksRandom(value)) return true;
  }
  return false;
}

/** A likely secret in a text: its kind and its line, never the secret itself. */
export interface SecretFinding {
  readonly name: string;
  readonly line: number;
}

/** Names the kinds of likely secret one line holds, such as a GitHub token, never the secret itself. */
export function secretKinds(line: string): string[] {
  const kinds = SECRET_PATTERNS.filter(([, pattern]) => pattern.test(line)).map(([name]) => name);
  return hasAssignedSecret(line) ? [...kinds, ASSIGNED_SECRET] : kinds;
}

/** Finds the first line of `text` that holds a likely secret, such as a GitHub token or a private key. */
export function findSecret(text: string): SecretFinding | undefined {
  for (const [index, line] of text.split('\n').entries()) {
    const [name] = secretKinds(line);
    if (name !== undefined) return { name, line: index + 1 };
  }
  return undefined;
}
