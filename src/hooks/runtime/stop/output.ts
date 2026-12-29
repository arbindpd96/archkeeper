import { secretKinds } from '../../../core/secrets.js';
import { escapeUnprintable } from '../../../core/text.js';

const LINES = 39;
const WIDTH = 200;
// A line is scanned well past what is shown, so a token the cut would split is still seen whole.
const SCANNED = 4000;
const PRIVATE_KEY =
  /-----BEGIN [A-Z ]{0,40}PRIVATE KEY(?: BLOCK)?-----[^]*?(?:-----END [A-Z ]{0,40}-----|$)/g;
const SECRET_VARIABLE = /(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|PASSPHRASE|CREDENTIALS?)$/i;

// The values of this process's own secret variables, which a test may print in any shape, the longest first.
function secretValues(env: NodeJS.ProcessEnv): string[] {
  return Object.entries(env)
    .flatMap(([name, value]) => (SECRET_VARIABLE.test(name) && value !== undefined ? [value] : []))
    .filter((value) => value.length >= 8)
    .sort((a, b) => b.length - a.length);
}

function shownLine(line: string, secrets: readonly string[]): string {
  const scanned = line.slice(0, SCANNED);
  const [kind] = secretKinds(scanned);
  if (kind !== undefined) return `> [line left out: it may hold a secret (${kind})]`;
  const hidden = secrets.reduce((text, secret) => text.replaceAll(secret, '[hidden]'), scanned);
  return `> ${escapeUnprintable(hidden).slice(0, WIDTH)}`;
}

/**
 * The last 39 lines a test command printed, blank ones left out, each escaped, cut to 200 characters and quoted with
 * `> `, so no output can pass for the hook's own words, and the reason stays under the 10,000 characters Claude Code
 * injects. A line with a likely secret is left out, and the value of an environment variable named like one is hidden.
 */
export function quotedOutput(output: string, env: NodeJS.ProcessEnv = process.env): string[] {
  const secrets = secretValues(env);
  return output
    .replace(PRIVATE_KEY, '[private key left out]')
    .split(/\r?\n|\r/)
    .filter((line) => line.trim() !== '')
    .slice(-LINES)
    .map((line) => shownLine(line, secrets));
}
