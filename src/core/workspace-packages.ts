import { pathSafetyProblem } from './path-safety.js';
import { PACKAGE_JSON, packageManifest } from './project-manifests.js';
import { type ProjectView, recordOf, stringsOf } from './stack-profile.js';

const PNPM_WORKSPACE = 'pnpm-workspace.yaml';
/** The most packages that are read, so that a very large workspace costs no time. */
export const MAX_PACKAGES = 50;
// A plain folder, or every folder in one. No other pattern is followed.
const FOLDER = /^(?:\.\/)?((?:(?!\.\.?(?:\/|$))[\w.-]+\/)*(?!\.\.?(?:\/|$))[\w.-]+)(\/\*)?\/?$/;
const PACKAGES_LIST = /^packages:[ \t]*(?:#.*)?\n((?:[ \t]*(?:#.*|-.*)?\n)*)/m;
const LIST_ITEM = /^[ \t]*-[ \t]*["']?([^"'#\s]+)/gm;

function patterns(view: ProjectView, names: readonly string[]): string[] {
  const workspaces = packageManifest(view.read(PACKAGE_JSON) ?? '')?.workspaces;
  const yaml = names.includes(PNPM_WORKSPACE) ? (view.read(PNPM_WORKSPACE) ?? '') : '';
  const list = PACKAGES_LIST.exec(`${yaml.replaceAll('\r\n', '\n')}\n`)?.[1] ?? '';
  return [
    ...stringsOf(workspaces),
    ...stringsOf(recordOf(workspaces)?.packages),
    ...[...list.matchAll(LIST_ITEM)].map(([, pattern = '']) => pattern),
  ];
}

// The view refuses a path with other characters, such as packages/@scope, and one that leads through a link. A link lists
// as an empty folder, so each part must stand in the list of the folder above it.
function isReadable({ list }: ProjectView, file: string): boolean {
  if (pathSafetyProblem(file) !== undefined) return false;
  const parts = file.split('/');
  return parts.every((part, at) => list(parts.slice(0, at).join('/')).includes(part));
}

/** The folders that one pattern names. */
function foldersOf(view: ProjectView, pattern: string): string[] {
  const [, folder, star] = FOLDER.exec(pattern) ?? [];
  if (folder === undefined) return [];
  if (star === undefined) return [folder];
  return isReadable(view, folder) ? view.list(folder).map((name) => `${folder}/${name}`) : [];
}

/**
 * The package.json paths of a workspace's packages, for the folders its root names, at most {@link MAX_PACKAGES}.
 * Give a view that lists each folder once, such as `openView` makes.
 */
export function packageFiles(view: ProjectView, names: readonly string[]): string[] {
  const all = patterns(view, names);
  const leftOut = new Set(
    all.filter((each) => each.startsWith('!')).flatMap((each) => foldersOf(view, each.slice(1))),
  );
  const files = new Set<string>();
  for (const folder of all.flatMap((each) => foldersOf(view, each))) {
    if (files.size === MAX_PACKAGES) break;
    const file = `${folder}/${PACKAGE_JSON}`;
    if (!leftOut.has(folder) && isReadable(view, file)) files.add(file);
  }
  return [...files];
}
