import { BRAND } from '../../core/brand.js';

// Docs are not the work a memory records or a test checks: anything under docs/, and Markdown and other markup
// anywhere. A .txt file counts as work, since requirements.txt and CMakeLists.txt are code.
const DOC_FILE = /\.(?:md|mdx|markdown|rst|adoc)$/i;

/**
 * Whether a project-relative path is work as the Stop hooks count it: not under `docs/`, not Markdown or other
 * markup, and not the kit's own state, such as the lock an update rewrites.
 */
export function isWorkFile(file: string): boolean {
  return !file.startsWith('docs/') && !file.startsWith(`${BRAND.stateDir}/`) && !DOC_FILE.test(file);
}

// What init and update write, apart from the docs and state isWorkFile leaves out. Git lists a folder it does not
// track yet as one entry, such as `.claude/`, so each folder counts as a whole.
const KIT_FILE = /^\.(?:(?:claude|agents)(?:\/|$)|(?:git(?:ignore|attributes)|prettierignore)$)/;

/** Whether a path is work that a report or a feature's memory is about: a work file that init and update never write. */
export function isFeatureWork(file: string): boolean {
  return isWorkFile(file) && !KIT_FILE.test(file) && !file.endsWith(BRAND.sidecarSuffix);
}
