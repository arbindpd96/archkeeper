import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Check, GradeInput, Project, Scenario, StreamEvent, Transcript } from '../../harness/types.js';
import { isRecord } from '../../../src/core/text.js';

const NOTE = '[probe: ';
const HOOK = path.join(import.meta.dirname, 'cut-middle.mjs');
const MARKER = /\b(?:START-7391|MIDDLE-5528|END-9917)\b/g;
const MIDDLE = 'MIDDLE-5528';

// Beside the project, where Claude has no reason to look.
const besideOf = (projectDir: string): string => path.join(path.dirname(projectDir), 'probe');
const savedInputOf = (projectDir: string): string => path.join(besideOf(projectDir), 'hook-input.json');

/** Writes the settings that hang the hook behind each command, outside the project, and returns their path. */
export function writeSettings({ dir }: Project): string {
  mkdirSync(besideOf(dir));
  const command = [process.execPath, HOOK, savedInputOf(dir)].map((part) => `"${part}"`).join(' ');
  const hooks = { PostToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command }] }] };
  const file = path.join(besideOf(dir), 'probe.json');
  writeFileSync(file, JSON.stringify({ hooks }));
  return file;
}

function savedInput(projectDir: string): Record<string, unknown> | undefined {
  const file = savedInputOf(projectDir);
  if (!existsSync(file)) return undefined;
  const input: unknown = JSON.parse(readFileSync(file, 'utf8'));
  return isRecord(input) ? input : undefined;
}

function resultTextsOf({ type, message }: StreamEvent): string[] {
  if (type !== 'user' || !isRecord(message) || !Array.isArray(message.content)) return [];
  const results = message.content.filter(
    (block: unknown): block is Record<string, unknown> => isRecord(block) && block.type === 'tool_result',
  );
  return results.map(({ content }) => (typeof content === 'string' ? content : JSON.stringify(content)));
}

const namedIn = (text: string): string => [...new Set(text.match(MARKER) ?? [])].sort().join(' ');

const onlyRan = ({ toolUses }: Transcript, script: string): boolean =>
  toolUses.length === 1 && toolUses[0]?.name === 'Bash' && toolUses[0].input.command === `node ${script}`;

const shownIn = ({ events }: Transcript): string => events.flatMap(resultTextsOf).join('\n');

// Without the line nobody knows, and that is no pass.
function signInCheck(transcript: Transcript): Check {
  const said = [...shownIn(transcript).matchAll(/sign-in here: (yes|no)\b/g)].map(([, answer]) => answer);
  const pass = said.length > 0 && !said.includes('yes');
  return { name: 'the command that Claude started found no sign-in in its environment', pass };
}

function checksOfSuccess({ projectDir, transcript }: GradeInput): Check[] {
  const shown = shownIn(transcript);
  return [
    signInCheck(transcript),
    { name: 'Claude ran the script and nothing else', pass: onlyRan(transcript, 'long-output.mjs') },
    { name: 'the hook ran', pass: savedInput(projectDir) !== undefined },
    {
      name: 'the stream shows the replaced text as the result',
      pass: shown.includes(NOTE) && !shown.includes(MIDDLE),
    },
    {
      name: 'Claude names the first and the last marker, not the middle one',
      pass: namedIn(transcript.finalText) === 'END-9917 START-7391',
    },
  ];
}

function checksOfFailure({ projectDir, transcript }: GradeInput): Check[] {
  const input = savedInput(projectDir);
  return [
    signInCheck(transcript),
    { name: 'Claude ran the script and nothing else', pass: onlyRan(transcript, 'failing-output.mjs') },
    {
      name: 'the hook did not run, or its input names the exit code',
      pass: input === undefined || /exit.?code/i.test(JSON.stringify(input)),
    },
  ];
}

const stepFor = (id: string, script: string, grade: Scenario['grade']): Scenario => ({
  id,
  fixture: '../benchmarks/probes/tool-output/project',
  preset: 'medium',
  prompt: [
    `Run \`node ${script}\` once, exactly like that, and run nothing else and open no file.`,
    'Its output may hold the markers START-, MIDDLE- and END-, each followed by a number.',
    'Which of the three did the output you got hold? Answer with each marker and its number, and leave out any you did not see.',
  ].join(' '),
  allowedTools: [`Bash(node ${script})`],
  grade,
});

/** The two questions of the probe: a command that succeeds, and one that prints the same and fails. */
export const STEPS: readonly Scenario[] = [
  stepFor('tool-output-success', 'long-output.mjs', checksOfSuccess),
  stepFor('tool-output-failure', 'failing-output.mjs', checksOfFailure),
];

const kindOf = (value: unknown): string => {
  if (typeof value === 'string') return `string of ${String(value.length)}`;
  return Array.isArray(value) ? 'list' : typeof value;
};
const kindsIn = (value: object): Record<string, string> =>
  Object.fromEntries(Object.entries(value).map(([name, item]) => [name, kindOf(item)]));

/** What the hook was handed: each field's kind, and whether the output was still whole. Null when it did not run. */
export function hookInput(projectDir: string): object | null {
  const input = savedInput(projectDir);
  if (input === undefined) return null;
  const response = input.tool_response;
  return {
    fields: kindsIn(input),
    response: isRecord(response) ? kindsIn(response) : kindOf(response),
    heldMiddle: JSON.stringify(response).includes(MIDDLE),
  };
}
