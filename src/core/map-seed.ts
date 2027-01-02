import { BRAND, type Brand } from './brand.js';
import { LEFT_OUT_FOLDERS } from './left-out-folders.js';
import { markdownTable, measuredAsPrettier, writable } from './markdown-table.js';
import { PACKAGE_JSON, packageManifest, PYPROJECT, tomlTable } from './project-manifests.js';
import { type ProjectView, recordOf, type StackProfile, stackSummary } from './stack-profile.js';
import { describingManifests, statedPurpose } from './stated-purpose.js';
import type { TemplateScope } from './template.js';
import { compareText } from './text.js';

const MAX_ROWS = 40;
const MAX_ENTRY_POINTS = 20;
const MAX_CONDITIONS = 4;
// A project names its .csproj freely, and a name with spaces could read as a sentence.
const PLAIN_FILE_NAME = /^[A-Za-z0-9.-]+$/;
const NO_LAYOUT = 'List the project folders here.';
// The command may have another name in a project that has its own /map.
const NO_ENTRY_POINTS =
  'Nobody looked beyond `package.json` and `pyproject.toml` yet: fill them in, or run the command named at the top.';
const PACKAGE_JSON_SPAN = `\`${PACKAGE_JSON}\``;
const PYPROJECT_SPAN = `\`${PYPROJECT}\``;

/** One entry point: what declares it, its name, any export conditions, and the file or function it runs. */
interface EntryPoint {
  readonly source: string;
  readonly name: string;
  readonly conditions: readonly string[];
  readonly target: string;
}

function stackLine(profile: StackProfile): string {
  const summary = stackSummary(profile);
  if (summary === '') return 'not detected';
  const frameworks = profile.frameworks.length === 0 ? '' : `; frameworks: ${profile.frameworks.join(', ')}`;
  return `${summary}${frameworks}`;
}

// A folder sits in the Layout table, which the kit pads as Prettier does, so a name it cannot measure is left out.
function writableFolder(folder: string, brand: Brand): boolean {
  return measuredAsPrettier(folder) && writable([folder], rowOf(folder), brand);
}

function folderAt(file: string, depth: number): string | undefined {
  let end = -1;
  for (let level = 0; level < depth; level += 1) {
    end = file.indexOf('/', end + 1);
    if (end === -1) return undefined;
  }
  return file.slice(0, end + 1);
}

function rowOf(folder: string): string {
  return `| \`${folder}\` | |`;
}

function listed(folder: string, brand: Brand): boolean {
  const names = folder.slice(0, -1).split('/');
  const leftOut = names.some((name) => LEFT_OUT_FOLDERS.has(name) || name === brand.stateDir);
  return !leftOut && writableFolder(folder, brand);
}

/** A folder of the Layout and how many tracked files lie in it, at any depth. */
type Counted = readonly [folder: string, files: number];

function foldersAt(tracked: readonly string[], depth: number, keep: (folder: string) => boolean): Counted[] {
  const counts = new Map<string, number>();
  for (const file of tracked) {
    const folder = folderAt(file, depth);
    if (folder !== undefined) counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  return [...counts].filter(([folder]) => keep(folder));
}

// The folders with the most files, in the order of their names; of two with as many, the first by name stays.
function largest(folders: readonly Counted[], most: number): string[] {
  const bySize = [...folders].sort(([a, inA], [b, inB]) => inB - inA || compareText(a, b));
  return bySize
    .slice(0, most)
    .map(([folder]) => folder)
    .sort(compareText);
}

// Folders of depth 1 and 2, each below its parent. The cap drops nested folders before top-level ones.
function layoutLines(tracked: readonly string[] | undefined, view: ProjectView, brand: Brand): string[] {
  if (tracked === undefined) return [NO_LAYOUT];
  const top = foldersAt(tracked, 1, (folder) => listed(folder, brand));
  const parents = new Set(top.map(([folder]) => folder));
  const nested = foldersAt(
    tracked,
    2,
    (folder) => parents.has(folderAt(folder, 1) ?? '') && listed(folder, brand),
  );
  const all = top.length + nested.length;
  if (all === 0) return [NO_LAYOUT];
  const most = all > MAX_ROWS ? MAX_ROWS - 1 : MAX_ROWS;
  const first = largest(top, most);
  const shown = [...first, ...largest(nested, most - first.length)].sort(compareText);
  const more = all - shown.length;
  const rest = more === 0 ? [] : [[`… and ${String(more)} more folders`, '']];
  const manifests = describingManifests(tracked);
  const row = (folder: string): string[] => [`\`${folder}\``, purposeCell(folder, manifests, view, brand)];
  return markdownTable([['Path', 'Purpose'], ...shown.map(row), ...rest]);
}

function purposeCell(folder: string, manifests: readonly string[], view: ProjectView, brand: Brand): string {
  const stated = statedPurpose(folder, manifests, view, brand);
  return stated === undefined ? '' : `\`${stated.text}\``;
}

// Claude sees these lines at the start of a session, so the description stands as a quote that names its file.
function overviewLines(
  profile: StackProfile,
  tracked: readonly string[] | undefined,
  view: ProjectView,
  brand: Brand,
): string[] {
  const stack = `- Stack: ${stackLine(profile)}`;
  const stated = statedPurpose('', describingManifests(tracked ?? []), view, brand);
  if (stated === undefined || !PLAIN_FILE_NAME.test(stated.manifest)) return [stack];
  const line = `- Described in \`${stated.manifest}\` as: \`${stated.text}\``;
  return writable([stated.manifest, stated.text], line, brand) ? [line, stack] : [stack];
}

function namedStrings(value: unknown): [name: string, text: string][] {
  return Object.entries(recordOf(value) ?? {}).flatMap(([name, text]) =>
    name !== '' && typeof text === 'string' && text !== '' ? [[name, text]] : [],
  );
}

function entry(source: string, name: string, target: string, conditions: readonly string[] = []): EntryPoint {
  return { source, name, conditions, target };
}

// A string bin is the package's own command, named after the package without its scope.
function binEntries(manifest: Readonly<Record<string, unknown>>): EntryPoint[] {
  const source = `${PACKAGE_JSON_SPAN} bin`;
  const { bin, name } = manifest;
  if (typeof bin !== 'string') {
    return namedStrings(bin).map(([command, target]) => entry(source, command, target));
  }
  const command = typeof name === 'string' ? name.replace(/^@[^/]*\//, '') : '';
  return bin === '' ? [] : [entry(source, command, bin)];
}

// Conditions nest, as in `{"node": {"import": "./a.mjs"}}`; a few levels cover real packages.
function exportTargets(value: unknown, conditions: readonly string[]): [string[], string][] {
  if (typeof value === 'string') return value === '' ? [] : [[[...conditions], value]];
  if (conditions.length === MAX_CONDITIONS) return [];
  return Object.entries(recordOf(value) ?? {}).flatMap(([condition, inner]) =>
    condition === '' ? [] : exportTargets(inner, [...conditions, condition]),
  );
}

// An exports object maps subpaths, which start with a dot, or else conditions of the package's main subpath.
function exportEntries(exports: unknown): EntryPoint[] {
  const source = `${PACKAGE_JSON_SPAN} exports`;
  const record = recordOf(exports);
  const bySubpath =
    record !== undefined && Object.keys(record).every((key) => key.startsWith('.'))
      ? Object.entries(record)
      : [['.', exports] as const];
  return bySubpath.flatMap(([subpath, value]) =>
    exportTargets(value, []).map(([conditions, target]) => entry(source, subpath, target, conditions)),
  );
}

function packageEntryPoints(view: ProjectView): EntryPoint[] {
  const manifest = packageManifest(view.read(PACKAGE_JSON) ?? '');
  if (manifest === undefined) return [];
  const main = typeof manifest.main === 'string' && manifest.main !== '' ? [manifest.main] : [];
  return [
    ...binEntries(manifest),
    ...main.map((target) => entry(`${PACKAGE_JSON_SPAN} main`, '', target)),
    ...exportEntries(manifest.exports),
  ];
}

function scriptEntryPoints(view: ProjectView): EntryPoint[] {
  const document = tomlTable(view.read(PYPROJECT) ?? '');
  const scripts = recordOf(document?.project)?.scripts;
  return namedStrings(scripts).map(([name, target]) => entry(`${PYPROJECT_SPAN} script`, name, target));
}

// Every value from the project sits in a code span, export conditions too, since they are arbitrary keys.
function entryLine({ source, name, conditions, target }: EntryPoint): string {
  const named = name === '' ? '' : ` \`${name}\``;
  const when =
    conditions.length === 0 ? '' : ` (${conditions.map((condition) => `\`${condition}\``).join(', ')})`;
  return `- ${source}${named}${when}: \`${target}\``;
}

function entryPointLines(view: ProjectView, brand: Brand): string[] {
  const lines = [...packageEntryPoints(view), ...scriptEntryPoints(view)].flatMap((point) => {
    const line = entryLine(point);
    return writable([point.name, point.target, ...point.conditions], line, brand) ? [line] : [];
  });
  if (lines.length === 0) return [NO_ENTRY_POINTS];
  if (lines.length <= MAX_ENTRY_POINTS) return lines;
  const more = lines.length - MAX_ENTRY_POINTS + 1;
  return [...lines.slice(0, MAX_ENTRY_POINTS - 1), `- … and ${String(more)} more`];
}

/**
 * The template values that seed `docs/architecture.md`: the overview, the folders and the entry points.
 * `tracked` lists the files git tracks, or is undefined when git gave no list.
 * A name or description that render would refuse is left out, so no file can stop a run.
 */
export function mapValues(
  profile: StackProfile,
  view: ProjectView,
  tracked: readonly string[] | undefined,
  brand: Brand = BRAND,
): TemplateScope {
  return {
    map: {
      overview: overviewLines(profile, tracked, view, brand),
      layout: layoutLines(tracked, view, brand),
      entryPoints: entryPointLines(view, brand),
    },
  };
}
