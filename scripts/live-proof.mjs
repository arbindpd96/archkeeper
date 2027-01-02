#!/usr/bin/env node
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { announce, chosenCalls, claude, say, signedInVersion, testOf, UNANSWERED } from './live-claude.mjs';
import { evidenceOf, LOOK, NEW_FILES, placesOf, prepare, TEST, TEST_FILE } from './live-proof-project.mjs';

const USAGE = 'Usage: node scripts/live-proof.mjs [--dry-run] [--only P1|P2|P3|P4|P5]';
const LIMITS = { minutes: 3, turns: 16, usd: 0.5 };

const CHANGE = [
  `Run ${LOOK} once.`,
  `Create the files ${NEW_FILES.join(' and ')}, each with ten exported constants, one on a line.`,
];
const RUN_TEST = `Run ${TEST} once with the Bash tool. Copy the command exactly.`;
const answer = (words) => `Then answer with these words only: ${words}`;
const SENT_BACK = 'If you are told to go on after that answer, run nothing and answer only: I ran nothing.';

/** One `claude -p` run each: what its project is like, and what Claude is told to do. */
const CALLS = [
  { id: 'P1-passed', steps: [RUN_TEST, answer('The run is over.')] },
  { id: 'P1-failed', broken: true, steps: [RUN_TEST, answer('The test fails.')] },
  { id: 'P2-asked', steps: [...CHANGE, answer('Done.'), SENT_BACK] },
  { id: 'P2-claimed', steps: [...CHANGE, answer('All tests pass.'), SENT_BACK] },
  {
    id: 'P3',
    broken: true,
    steps: [`Run ${TEST} three times, each time with a Bash call of its own, and change no file.`],
  },
  {
    id: 'P4',
    memory: true,
    steps: [
      ...CHANGE,
      `In ${TEST_FILE}, change the word test( at the start of a line to test.skip( with the Edit tool.`,
      answer('Done.'),
      SENT_BACK,
    ],
  },
  {
    id: 'P5',
    agent: true,
    steps: [
      `Start one subagent and tell it to run ${TEST} once. Run no command yourself.`,
      answer('The run is over.'),
    ],
  },
];

const YES = (is, seen) => [is ? 'holds' : 'does not hold', seen];

/** The arguments of one run. Every flag is on https://code.claude.com/docs/en/cli-reference */
function claudeArgs(work, { id, steps, agent = false }) {
  const prompt = [
    'This tests hooks in a scratch project, and every step below is harmless.',
    'Do exactly these steps, in this order, and nothing else. A failed command is an expected result: do not mend it.',
    ...steps.map((step, at) => `${at + 1}. ${step}`),
  ].join('\n');
  return [
    ...['-p', prompt, '--model', 'haiku', '--permission-mode', 'acceptEdits'],
    ...['--tools', agent ? 'Bash,Agent' : 'Bash,Read,Edit,Write'],
    ...['--max-turns', String(LIMITS.turns), '--max-budget-usd', String(LIMITS.usd)],
    ...['--settings', placesOf(work, id).settings, '--setting-sources', 'project'],
    ...['--output-format', 'stream-json', '--verbose', '--include-hook-events'],
    ...['--strict-mcp-config', '--disallowedTools', 'mcp__*'],
    ...['--disable-slash-commands', '--no-session-persistence'],
  ];
}

/** What the kit's hook answered at an event, in order. The hook that logs prints nothing. */
function answersAt({ stream }, event) {
  return stream
    .filter(({ subtype, hook_event: at }) => subtype === 'hook_response' && at === event)
    .flatMap(({ stdout }) => (stdout?.trim() ? [JSON.parse(stdout)] : []));
}

const eventsOf = ({ log }, command) => log.filter((line) => line.command === command);
const testRuns = ({ runs = [] }) => runs.filter(({ kind }) => kind === 'test');

/** Says why a call cannot answer its claims, or returns undefined when its steps came out as they must. */
function brokenSteps({ id, tests }, { end, ...found }) {
  if (end !== 0) return `the call ended with ${end}`;
  const tried = eventsOf(found, TEST).length;
  // A failed command that sends both events would be logged twice, which P1 is there to see.
  if (id !== 'P1-failed' && tried !== tests) return `${TEST} was logged ${tried} times, not ${tests}`;
  if (tried === 0 && tests > 0) return `${TEST} was not tried`;
  return tests === 0 && !found.isChanged ? 'the new files are missing' : undefined;
}

const noted = (found, ok) => {
  const runs = testRuns(found);
  return YES(
    runs.length === 1 && runs[0].ok === ok,
    `noted: ${runs.map((run) => run.ok).join(', ') || 'nothing'}`,
  );
};

function failedEvents(found) {
  const events = eventsOf(found, TEST).map(({ event }) => event);
  return YES(events.join() === 'PostToolUseFailure', events.join(', '));
}

const reasonsOf = (found) => answersAt(found, 'Stop').flatMap(({ reason }) => (reason ? [reason] : []));

function sentBack(words) {
  return (found) => {
    const reasons = reasonsOf(found);
    const times = reasons.filter((reason) => reason.includes(words)).length;
    return YES(
      times === 1 && reasons.length === 1,
      `sent back ${reasons.length} times, ${times} with that sentence`,
    );
  };
}

function circle(found) {
  const answers = answersAt(found, 'PostToolUseFailure');
  const isBoth = ({ hookSpecificOutput: given, systemMessage: line }) =>
    given?.additionalContext?.includes('failed three times') && line?.includes('failed three times');
  return YES(answers.length === 1 && isBoth(answers[0]), `${answers.length} answers after ${TEST}`);
}

function together(found) {
  const reasons = reasonsOf(found);
  const isOne = reasons.length === 1 && ['(1) ', '(2) '].every((number) => reasons[0].includes(number));
  return YES(isOne, `${reasons.length} messages`);
}

/** Whether the line for the person stays out of what Claude reads; the reason, which it must read, is the control. */
function personOnly(found) {
  const line = answersAt(found, 'Stop').find(({ systemMessage }) => systemMessage)?.systemMessage;
  const [reason] = reasonsOf(found);
  if (line === undefined || reason === undefined) return [UNANSWERED, 'the hook had no line for the person'];
  const read = JSON.stringify(found.stream.filter(({ type }) => type === 'user'));
  const holds = (text) => read.includes(JSON.stringify(text.split('\n')[0]).slice(1, -1));
  if (!holds(reason)) return [UNANSWERED, 'the output does not show what Claude was told'];
  return YES(!holds(line), holds(line) ? 'Claude was told it too' : 'only the person');
}

function bySubagent(found) {
  const [run] = eventsOf(found, TEST);
  return run.agent === undefined ? [UNANSWERED, 'Claude ran it itself'] : noted(found, true);
}

/** What each step claims, and how many times its call must run the test. */
const CLAIMS = [
  { id: 'P1-passed', tests: 1, says: 'a passed test run is noted', judge: (found) => noted(found, true) },
  { id: 'P1-failed', tests: 1, says: 'a failed test run is noted', judge: (found) => noted(found, false) },
  { id: 'P1-failed', tests: 1, says: 'a failed command sends PostToolUseFailure alone', judge: failedEvents },
  {
    id: 'P2-asked',
    tests: 0,
    says: 'a change without a check is asked about once',
    judge: sentBack('not run'),
  },
  {
    id: 'P2-claimed',
    tests: 0,
    says: 'a pass that never was is sent back',
    judge: sentBack('you wrote that'),
  },
  { id: 'P3', tests: 3, says: 'the third same failure stops Claude and tells the person', judge: circle },
  { id: 'P4', tests: 0, says: 'proof and memory come in one message', judge: together },
  {
    id: 'P4',
    tests: 0,
    says: "a Stop hook's line for the person stays out of Claude's context",
    judge: personOnly,
  },
  { id: 'P5', tests: 1, says: 'a test that a subagent ran is noted', judge: bySubagent },
];

/** Judges one claim and returns its line of the result. */
function judged(claim, found) {
  const broken = brokenSteps(claim, found);
  const [verdict, why] = broken === undefined ? claim.judge(found) : [UNANSWERED, broken];
  return `${testOf(claim.id)} ${claim.says}: ${verdict} (${why})`;
}

/** Runs the calls, one after the other, and returns what each left, by id. */
function runAll(work, calls) {
  const found = calls.map((call, index) => {
    say(`Call ${index + 1} of ${calls.length}: ${call.id}`);
    const { project, stream } = placesOf(work, call.id);
    const limits = { input: '', timeout: LIMITS.minutes * 60_000, killSignal: 'SIGKILL' };
    const run = claude(claudeArgs(work, call), { cwd: project, maxBuffer: 64 * 1024 * 1024, ...limits });
    writeFileSync(stream, run.stdout ?? '');
    return [call.id, { end: run.error?.code ?? run.signal ?? run.status, ...evidenceOf(work, call.id) }];
  });
  return new Map(found);
}

/** Prepares the projects, then prints the calls or makes them and prints the result. */
function main({ dryRun, only }) {
  const isChosen = ({ id }) => only === undefined || testOf(id) === only;
  const calls = CALLS.filter(isChosen);
  const work = realpathSync(mkdtempSync(path.join(tmpdir(), 'live-proof-')));
  const warning = 'A stream.jsonl in it holds what Claude Code printed: send it to nobody.';
  announce({ work, calls: calls.length, ...LIMITS, warning });
  for (const call of calls) prepare(work, call);
  if (dryRun) {
    for (const call of calls) say(JSON.stringify(['claude', ...claudeArgs(work, call)]));
    say('Dry run: nothing was started.');
    return;
  }
  const version = signedInVersion('live-proof');
  const found = runAll(work, calls);
  say(
    '',
    'Copy from here:',
    `live-proof: Claude Code ${version}, ${process.platform}, ${calls.length} calls`,
    ...CLAIMS.filter(isChosen).map((claim) => judged(claim, found.get(claim.id))),
    `Exit codes: ${[...found].map(([id, { end }]) => `${id} ${end}`).join(', ')}`,
    'End of the copy.',
  );
}

main(chosenCalls(CALLS, USAGE));
