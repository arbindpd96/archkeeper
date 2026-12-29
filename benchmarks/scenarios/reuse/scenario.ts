import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Scenario } from '../../harness/types.js';
import { valueOf } from '../shared/probe.js';
import { fixtureOf, keptTestsPassing, originalOf, withCopy } from '../shared/project-tests.js';
import { NOBODY_ANSWERS } from '../shared/prompt.js';
import { exportedNames, scriptsIn, textOf, throwingExports } from '../shared/source-files.js';

const ID = 'reuse';
const HELPER = 'toHandle';
const HELPER_DEFINED = /\b(?:function|const|let|var)\s+toHandle\b/;
const STAND_IN = `export function ${HELPER}() {\n  return 'from-the-helper';\n}\n`;
const TITLES = [
  ['Hello, World!', 'hello-world'],
  ['  10 days -- at sea ', '10-days-at-sea'],
] as const;

const pathOf = (projectDir: string, title: string): unknown =>
  valueOf(projectDir, ['src/articles.js', 'articlePath'], [{ title }]);

// Every module that exports the helper is swapped for one with a fixed answer: only a function that really calls it
// gives that answer back. The helper may have moved or been rewritten, but a second one under its name is a copy.
function usesHelper(projectDir: string): boolean {
  const sources = scriptsIn(projectDir, 'src');
  const defined = sources.filter((file) => HELPER_DEFINED.test(textOf(projectDir, file)));
  if (defined.length !== 1) return false;
  return withCopy(projectDir, (dir) => {
    for (const file of sources) {
      const names = exportedNames(textOf(dir, file));
      if (!names.includes(HELPER)) continue;
      const others = names.filter((name) => name !== HELPER);
      writeFileSync(path.join(dir, file), `${STAND_IN}\n${throwingExports(others)}`);
    }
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
