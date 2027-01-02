import { gitRunner } from '../../../system/git.js';
import type { Language } from './functions.js';

/** How many source files the index takes in, besides the edited ones. */
export const MAX_FILES = 3000;

// Folders of generated or outside code and of tests, and every hidden folder, the kit's own state among them.
const SKIPPED_FOLDER =
  /(?:^|\/)(?:\.[^/]*|node_modules|bower_components|vendor|third_party|dist|build|out|target|coverage|_*generated_*|__pycache__|venv|env|site-packages|migrations|_*tests?_*|__mocks__|spec|e2e|fixtures|examples)\//i;
// Declarations, bundles, generated files, tests, and files named for the secrets they hold.
const SKIPPED_FILE =
  /(?:\.d\.[cm]?ts|\.min\.[cm]?js|[._-](?:generated|gen|test|spec|stories)\.\w+|_pb2(?:_grpc)?\.py|(?:^|\/)(?:test_[^/]*|conftest|secrets?|credentials?)\.\w+)$/i;

/** The language the duplicate checker reads a file as, or undefined for one it leaves alone. */
export function languageOf(relative: string): Language | undefined {
  if (SKIPPED_FOLDER.test(relative) || SKIPPED_FILE.test(relative)) return undefined;
  if (/\.(?:[cm]?[jt]s|[jt]sx)$/i.test(relative)) return 'js';
  return /\.py$/i.test(relative) ? 'py' : undefined;
}

/**
 * The project's source files, as git lists them: tracked or new, never an ignored one, which may be private.
 * The edited file comes first, then the ones in its top folder. None without git, since nothing else says what is ignored.
 * Undefined when git did not finish. Past `MAX_FILES` an edit gets no other new file, since the search for them is slow.
 */
export function sourceFilesOf(projectDir: string, edited: string): string[] | undefined {
  const git = gitRunner(projectDir, 1000, 16_000_000);
  const files: string[] = [];
  for (const which of ['--cached', '--others --exclude-standard']) {
    const only = edited !== '' && files.length > MAX_FILES ? ['--', `:(literal)${edited}`] : [];
    const listed = git?.([...`ls-files -z ${which}`.split(' '), ...only]);
    if (listed?.status === null) return undefined;
    if (listed?.status !== 0) return [];
    files.push(...new Set(listed.stdout.split('\0').filter(languageOf)));
  }
  const top = edited.slice(0, edited.indexOf('/') + 1);
  const isNear = (file: string): number => Number(file === edited) + Number(file.startsWith(top));
  return files.sort((a, b) => isNear(b) - isNear(a));
}
