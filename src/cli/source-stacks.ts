import type { SourceStacks } from '../core/resolve.js';
import { type Stack, STACKS } from '../core/schema-parts.js';
import { languageOf } from '../hooks/runtime/duplicates/source-files.js';
import { projectFiles, trackedFiles } from './git-state.js';
import { previousLock } from './install.js';
import type { Run } from './run.js';

/** The run that asks, and whether a file that git does not track yet can turn a module on, as it can at setup. */
export type SourceRun = Pick<Run, 'kit' | 'brand' | 'rootReal'> & { readonly untrackedCounts?: boolean };

function stacksOf(files: readonly string[]): Stack[] {
  const languages = new Set(files.map(languageOf));
  const has = { ts: languages.has('js'), python: languages.has('py') };
  return STACKS.filter((stack) => has[stack]);
}

/**
 * The stacks that the project's source files show, for one module; the kit's own files, such as a linter config, do not.
 * Any file keeps a module the lock has, and without an answer from git it stays too. An update adds one only for a file
 * that git tracks, since a colleague's copy of the project lacks the others.
 */
export function sourceStacksFor(run: SourceRun, id: string): SourceStacks {
  const lock = previousLock(run.rootReal, run.kit, run.brand);
  const isInstalled = lock?.modules.includes(id) === true;
  const isAny = isInstalled || run.untrackedCounts === true;
  const files = isAny ? projectFiles(run.rootReal) : trackedFiles(run.rootReal);
  if (files === undefined) {
    return { stacks: isInstalled ? STACKS : [], none: 'git did not list the files of this project' };
  }
  const stacks = stacksOf(files.filter((file) => lock?.files.has(file) !== true));
  return { stacks, none: isAny ? 'this project has none' : 'git tracks no such file here' };
}
