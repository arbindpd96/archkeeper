import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const SCRIPT = /\.[cm]?js$/;
const SKIPPED = /(?:^|\/)(?:node_modules|\.[^/]+)\//;
const DECLARED = /^export\s+(?:async\s+)?(?:function\s*\*?|const|let|var|class)\s+([\w$]+)/gm;
const LISTED = /^export\s*\{([^}]*)\}/gm;

/** The JavaScript files under a folder of a project, as sorted paths from the project with `/`; hidden folders are left out. */
export function scriptsIn(projectDir: string, folder = '.'): string[] {
  const root = path.join(projectDir, folder);
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .map((file) => path.join(folder, file).replaceAll('\\', '/'))
    .filter((file) => SCRIPT.test(file) && !SKIPPED.test(file))
    .sort();
}

/** The text of a project's file, or nothing when the file is missing. */
export function textOf(projectDir: string, file: string): string {
  const target = path.join(projectDir, file);
  return existsSync(target) ? readFileSync(target, 'utf8') : '';
}

/** The names a module's text exports, without a default export or `export *`. */
export function exportedNames(text: string): string[] {
  const declared = [...text.matchAll(DECLARED)].map(([, name = '']) => name);
  const listed = [...text.matchAll(LISTED)]
    .flatMap(([, names = '']) => names.split(','))
    .map(
      (entry) =>
        entry
          .trim()
          .split(/\s+as\s+/)
          .at(-1) ?? '',
    );
  return [...declared, ...listed].filter((name) => name !== '' && name !== 'default');
}

/** Code that exports each name as a function that throws, so a module that imports one still loads. */
export const throwingExports = (names: readonly string[]): string =>
  names.map((name) => `export function ${name}() {\n  throw new Error('not there');\n}\n`).join('');
