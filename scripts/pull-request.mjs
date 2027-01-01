import { git, gitRevision } from './lib.mjs';

const NEXT_STEP = 'Fetch the full history (actions/checkout fetch-depth: 0) and pass two existing commits.';

/** Returns the pull request's base and head from the command line, or exits 2 with `usage`. */
export function baseAndHead(usage) {
  return [process.argv[2], process.argv[3]].map((value) => gitRevision(value, usage));
}

/** Runs git on the pull request's history, or exits 2 saying that it could not `action` and to fetch all of it. */
export function historyGit(args, action) {
  return git(args, { action, nextStep: NEXT_STEP });
}

/** Returns the version in package.json at a commit. */
export function versionAt(commit) {
  const manifest = historyGit(['show', `${commit}:package.json`], `read package.json at ${commit}`);
  return JSON.parse(manifest).version;
}

/** Returns the commit where `head` left `base`. */
export function mergeBase(base, head) {
  return historyGit(['merge-base', base, head], `compare ${base} with ${head}`).trim();
}

/** Lists the files changed since `head` left `base`, only those under `paths` when given, with git's status letter. */
export function changedFiles(base, head, paths = []) {
  const args = ['diff', '--name-status', '--no-renames', '-z', `${base}...${head}`, '--', ...paths];
  const fields = historyGit(args, `compare ${base} with ${head}`).split('\0').filter(Boolean);
  const changes = [];
  for (let index = 0; index + 1 < fields.length; index += 2) {
    changes.push({ status: fields[index], file: fields[index + 1] });
  }
  return changes;
}
