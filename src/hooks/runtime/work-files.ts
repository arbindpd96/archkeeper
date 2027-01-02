import { BRAND } from '../../core/brand.js';

// What no check reads: docs, plain text and tables, pictures, sound and film, fonts, and archives.
const NO_WORK =
  /\.(?:md|mdx|markdown|rst|adoc|txt|csv|log|pdf|png|jpe?g|gif|webp|avif|svg|ico|bmp|tiff?|mp3|wav|ogg|m4a|mp4|mov|webm|woff2?|ttf|otf|eot|zip|tar|t?gz|bz2|xz|7z|rar)$|(?:^|\/)(?:licen[cs]e|copying|notice|authors)$/i;
// A test may read each file that lies with the tests. And these .txt files are code: lists of Python packages, and a
// build with CMake.
const STILL_WORK =
  /(?:^|\/)(?:_*(?:tests?|spec|fixtures?|testdata)_*\/|(?:(?:[\w-]+[-_])?(?:requirements|constraints)[\w.-]*|requirements\/[^/]+|CMakeLists)\.txt$)/i;

/** Whether a project-relative path is work, as the Stop hooks count it: a check may read it, and it is no state of ours. */
export function isWorkFile(file: string): boolean {
  if (file.startsWith('docs/') || file.startsWith(`${BRAND.stateDir}/`)) return false;
  return !NO_WORK.test(file) || STILL_WORK.test(file);
}

// What init and update write, apart from the docs and state isWorkFile leaves out. Git lists a folder it does not
// track yet as one entry, such as `.claude/`, so each folder counts as a whole.
const KIT_FILE = /^\.(?:(?:claude|agents)(?:\/|$)|(?:git(?:ignore|attributes)|prettierignore)$)/;

/** Whether a path is work that a report or a feature's memory is about: a work file that init and update never write. */
export function isFeatureWork(file: string): boolean {
  return isWorkFile(file) && !KIT_FILE.test(file) && !file.endsWith(BRAND.sidecarSuffix);
}
