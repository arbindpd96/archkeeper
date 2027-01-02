import { WORDS } from '../core/command-words.js';
import type { GitState } from './git-state.js';

interface GitWords {
  /** In the row of the start screen. */
  readonly row: string;
  /** Above the question to a person at a terminal. */
  readonly line: string;
  /** What is wrong, as it follows the project's path in a warning. */
  readonly problem: string;
  /** What to do about it, such as `run git init and commit first`. */
  readonly fix: string;
}

const UNCHECKED = {
  row: 'could not be checked',
  line: "Git could not be checked, so we can't say whether it could undo the setup.",
};

/** What each reader is told of a git state other than clean. */
export const GIT_WORDS: Readonly<Record<Exclude<GitState, 'clean'>, GitWords>> = {
  dirty: {
    row: 'changes that are not committed yet',
    line: 'You have changes that are not committed. Git could not tell them from ours.',
    problem: `has uncommitted changes, so git cannot tell them apart from what ${WORDS.setup} changes`,
    fix: 'commit or stash your changes first',
  },
  'not-a-repo': {
    row: 'not used here yet',
    line: 'This folder does not use git, so git could not undo the setup.',
    problem: `is not a git repository, so git cannot show or undo what ${WORDS.setup} changes`,
    fix: 'run git init and commit first',
  },
  ignored: {
    row: 'this folder is ignored by git',
    line: 'Git ignores this folder, so it could not undo the setup.',
    problem: `is ignored by its git repository, so git cannot show or undo what ${WORDS.setup} changes`,
    fix: 'stop ignoring it and commit it first',
  },
  unknown: {
    ...UNCHECKED,
    problem: `could not be checked with git, so ${WORDS.setup} cannot tell whether git can undo its changes`,
    fix: 'check that git is installed and works here',
  },
  filters: {
    ...UNCHECKED,
    problem: `has a repository whose own config sets a filter program or a partial clone's promisor remote, which git status could run or fetch from, so ${WORDS.setup} did not ask git`,
    fix: 'check the filter and remote entries in its .git/config',
  },
};
