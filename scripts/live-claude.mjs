import { spawnSync } from 'node:child_process';
import { exitWith } from './lib.mjs';

/** The verdict of a claim whose controls did not come out as they must. */
export const UNANSWERED = "can't be answered this way";

// A Claude Code or npm that started this script must not change how the runs behave.
const INHERITED =
  /^(npm_.*|CLAUDECODE|CLAUDE_CODE_CHILD_SESSION|CLAUDE_CODE_ENTRYPOINT|CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR)$/i;

/** Starts claude without a shell. */
export function claude(args, { env = {}, ...options }) {
  const kept = Object.entries(process.env).filter(([name]) => !INHERITED.test(name));
  return spawnSync('claude', args, {
    encoding: 'utf8',
    env: { ...Object.fromEntries(kept), ...env },
    ...options,
  });
}

/** Returns the version of a signed-in Claude Code, or exits. The account's details in the status are never read. */
export function signedInVersion(script) {
  const version = /\d+\.\d+\.\d+/.exec(claude(['--version'], { timeout: 30_000 }).stdout ?? '')?.[0];
  if (version === undefined) {
    exitWith(`${script}: \`claude --version\` did not answer. Is it on PATH?`, 1);
  }
  if (claude(['auth', 'status'], { stdio: 'ignore', timeout: 30_000 }).status !== 0) {
    exitWith(`${script}: Claude Code is not signed in. Run \`claude\`, sign in, then start this again.`, 1);
  }
  return version;
}

/** The test that a call belongs to, such as `T8` for `T8-slow`. */
export const testOf = (id) => id.slice(0, 2);

/** Reads `--dry-run` and `--only <test>` from the command line, or exits with the usage. */
export function chosenCalls(calls, usage) {
  const args = process.argv.slice(2);
  const [flag, only, ...more] = args.filter((arg) => arg !== '--dry-run');
  const isKnown = flag === '--only' && calls.some(({ id }) => testOf(id) === only) && more.length === 0;
  if (flag !== undefined && !isKnown) exitWith(usage, 2);
  return { dryRun: args.includes('--dry-run'), only };
}

/** Prints lines on stdout. */
export const say = (...lines) => process.stdout.write(`${lines.join('\n')}\n`);

/** Says what will happen, before anything is started. */
export function announce({ work, calls, minutes, turns, usd, warning }) {
  say(
    `This works only in a new temporary folder: ${work}`,
    'It changes none of your settings or projects. Claude Code and npm may keep their usual records in your home folder.',
    `It makes ${calls} calls to Claude (model haiku), one after the other. Each stops after ${turns} turns,`,
    `${minutes} minutes or about $${usd}: together at most ${calls * minutes} minutes and about $${calls * usd}.`,
    `The folder stays, so you can look at it. ${warning}`,
    'You can stop it with Ctrl+C; then there is no result to copy.',
    '',
  );
}
