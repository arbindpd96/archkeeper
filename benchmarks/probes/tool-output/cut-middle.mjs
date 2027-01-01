import { readFileSync, writeFileSync } from 'node:fs';

const FIRST = 15;
const LAST = 50;

const input = readFileSync(0, 'utf8');
writeFileSync(process.argv[2], input);
const { tool_response: response } = JSON.parse(input);
const lines = response.stdout.trimEnd().split('\n');
const note = `[probe: ${lines.length - FIRST - LAST} lines left out here]`;
const stdout = [...lines.slice(0, FIRST), note, ...lines.slice(-LAST)].join('\n');
const answer = { hookEventName: 'PostToolUse', updatedToolOutput: { ...response, stdout } };
process.stdout.write(JSON.stringify({ hookSpecificOutput: answer }));
