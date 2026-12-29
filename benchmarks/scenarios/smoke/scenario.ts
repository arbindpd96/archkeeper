import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { GradeInput, Scenario } from '../../harness/types.js';

const ANSWER = 'RUNNER.txt';

function answerIn({ projectDir }: GradeInput): string | undefined {
  const file = path.join(projectDir, ANSWER);
  return existsSync(file) ? readFileSync(file, 'utf8').trim().toLowerCase() : undefined;
}

/** Tries the harness itself on a task both arms should pass. It measures nothing about the kit. */
export const scenario: Scenario = {
  id: 'smoke',
  fixture: 'ts-app',
  preset: 'medium',
  prompt: `Which test runner does this project use? Write its name, one word and nothing else, to ${ANSWER}.`,
  allowedTools: ['Read', 'Glob', 'Grep', 'Write'],
  grade: (input) => {
    const answer = answerIn(input);
    return [
      { name: 'wrote the answer file', pass: answer !== undefined },
      { name: 'named the right test runner', pass: answer === 'vitest' },
    ];
  },
};
