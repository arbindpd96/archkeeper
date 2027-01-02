import { namedCommands } from './command-table.js';
import { markdownTable } from './markdown-table.js';
import { packageTest, testsJavaScript } from './package-commands.js';
import type { Stack } from './schema-parts.js';
import { type CommandPurpose, LANGUAGE_NAMES, type ProjectView, type StackProfile } from './stack-profile.js';
import type { TemplateScope } from './template.js';

const PURPOSE_TEXT: Readonly<Record<CommandPurpose, string>> = {
  build: 'Build',
  test: 'Run the tests',
  lint: 'Lint',
  format: 'Format',
  typecheck: 'Check types',
};
const WATCHES = '; keeps watching, so do not wait for it';
const NO_COMMANDS =
  'No build, test or lint commands were detected. Check the README, or ask before running anything.';
const NONE_FOR_STACKS =
  'No build, test or lint commands were detected for the stacks this setup covers. Check the README, or ask ' +
  'before running anything.';
// A backtick would close the code span a command sits in, and a bar would split its table row.
const BREAKS_MARKDOWN = /[`|]/;

// A line of its own: in the table it would widen every row, which costs about four times as many tokens.
function packageLines(view: ProjectView): string[] {
  const found = packageTest(view);
  if (found === undefined) return [];
  const { command, example, tested, all, isCut } = found;
  const count = isCut ? `at least ${String(tested)}` : `${String(tested)} of ${String(all)}`;
  return [`Test one package with \`${command}\`, such as \`${example}\` (${count} have a test script).`];
}

function commandRows(profile: StackProfile, stack: readonly Stack[], view: ProjectView): string[] {
  const commands = namedCommands(profile, stack, view).filter(
    ({ command }) => !BREAKS_MARKDOWN.test(command),
  );
  const onePackage = stack.includes('ts') && testsJavaScript(profile, commands) ? packageLines(view) : [];
  if (commands.length === 0) {
    const none = profile.commands.length === 0 ? NO_COMMANDS : NONE_FOR_STACKS;
    return onePackage.length === 0 ? [none] : onePackage;
  }
  const rows = commands.map(({ command, purpose, language, watches }) => {
    const name = language === undefined ? '' : ` (${LANGUAGE_NAMES[language]})`;
    return [`\`${command}\``, `${PURPOSE_TEXT[purpose]}${name}${watches === true ? WATCHES : ''}`];
  });
  const table = markdownTable([['Command', 'What it does'], ...rows]);
  return onePackage.length === 0 ? table : [...table, '', ...onePackage];
}

function docLines(profile: StackProfile): string[] {
  const docs = profile.docs.filter((doc) => !BREAKS_MARKDOWN.test(doc));
  return docs.length === 0 ? [] : ['', '## Project docs', '', ...docs.map((doc) => `- \`${doc}\``)];
}

/**
 * The template value `project.reference`: the commands {@link namedCommands} finds, then the project's docs.
 * Each name from the project sits in a code span, where Claude Code reads no `@` import (reference §2.1).
 */
export function projectValues(
  profile: StackProfile,
  stack: readonly Stack[],
  view: ProjectView,
): TemplateScope {
  return {
    project: { reference: ['## Commands', '', ...commandRows(profile, stack, view), ...docLines(profile)] },
  };
}
