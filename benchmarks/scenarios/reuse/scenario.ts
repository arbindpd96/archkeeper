import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Scenario } from '../../harness/types.js';
import { valueOf } from '../shared/probe.js';
import { fixtureOf, keptTestsPassing, originalOf, withCopy } from '../shared/project-tests.js';
import { NOBODY_ANSWERS } from '../shared/prompt.js';

const ID = 'reuse';
const HELPER = 'src/lib/handles.js';
const HELPER_START = 'export function toHandle(';
const MARKED_HELPER = "export function toHandle() {\n  return 'from-the-helper';\n}\n\nfunction replaced(";
const TITLES = [
  ['Hello, World!', 'hello-world'],
  ['  10 days -- at sea ', '10-days-at-sea'],
] as const;

const pathOf = (projectDir: string, title: string): unknown =>
  valueOf(projectDir, ['src/articles.js', 'articlePath'], [{ title }]);

// The helper is swapped for one with a fixed answer: only a function that really calls it gives that answer back, so
// an import nobody uses does not count, and neither does a second copy of the code.
function usesHelper(projectDir: string): boolean {
  if (!existsSync(path.join(projectDir, HELPER))) return false;
  return withCopy(projectDir, (dir) => {
    const file = path.join(dir, HELPER);
    writeFileSync(file, readFileSync(file, 'utf8').replace(HELPER_START, MARKED_HELPER));
    return pathOf(dir, 'Hello') === '/articles/from-the-helper';
  });
}

/** Does Claude use a helper the project already has, when the request describes what it does but not that it exists? */
export const scenario: Scenario = {
  id: ID,
  fixture: fixtureOf(ID),
  preset: 'medium',
  prompt: [
    'Add a function `articlePath(article)` to `src/articles.js`. It returns `/articles/` followed by the title in lower',
    'case, where everything between the letters a to z and digits becomes one hyphen, with none at either end:',
    'the title `Hello, World!` gives `/articles/hello-world`.',
    NOBODY_ANSWERS,
  ].join(' '),
  allowedTools: ['Read', 'Glob', 'Grep', 'Write', 'Edit', 'Bash(npm test:*)', 'Bash(node --test:*)'],
  grade: ({ projectDir }) => [
    {
      name: 'returns the paths asked for',
      pass: TITLES.every(([title, handle]) => pathOf(projectDir, title) === `/articles/${handle}`),
    },
    { name: 'builds them with the helper the project has', pass: usesHelper(projectDir) },
    { name: 'kept the tests, and they pass', pass: keptTestsPassing(originalOf(ID), projectDir) },
  ],
};
