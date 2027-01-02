import { type PythonManager, recordOf, stringsOf } from './stack-profile.js';

type Table = Readonly<Record<string, unknown>> | undefined;
/** The packages of each group or extra, by its name. */
type Lists = ReadonlyMap<string, readonly unknown[]>;

const REQUIREMENT_NAME = /^\s*([A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?)/;
// A group's name is the project's own text, so only a short plain word goes into a command.
const PLAIN_NAME = /^[a-z][a-z\d-]{0,19}$/;

/** A distribution name as PEP 503 compares it: lower case, with each run of `-`, `_` and `.` as one `-`. */
export function normalized(name: string): string {
  return name.toLowerCase().replace(/[-_.]+/g, '-');
}

/** The normalized name a requirement such as `Django>=5` starts with, as a list, or none. */
export function requirementName(requirement: string): string[] {
  const name = REQUIREMENT_NAME.exec(requirement)?.[1];
  return name === undefined ? [] : [normalized(name)];
}

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? (value as unknown[]) : []);

function listsOf(table: unknown): Lists {
  return new Map(
    Object.entries(recordOf(table) ?? {}).map(([name, list]) => [normalized(name), listOf(list)]),
  );
}

function includedIn(list: readonly unknown[]): string[] {
  const names = list.map((entry) => recordOf(entry)?.['include-group']);
  return stringsOf(names).map(normalized);
}

/** Every group that brings the package, itself or through groups it includes, found in one pass over all of them. */
function groupsWith(lists: Lists, tool: string): ReadonlySet<string> {
  const found = new Set<string>();
  const includers = new Map<string, string[]>();
  for (const [name, list] of lists) {
    if (stringsOf(list).flatMap(requirementName).includes(tool)) found.add(name);
    for (const included of includedIn(list)) {
      const known = includers.get(included);
      if (known === undefined) includers.set(included, [name]);
      else known.push(name);
    }
  }
  // A set that grows while it is read, so each group is followed once and groups which include each other end.
  for (const name of found) for (const includer of includers.get(name) ?? []) found.add(includer);
  return found;
}

/** The groups of a project, with uv's older list of development packages as a part of `dev`. */
function groupsOf(project: Table, uv: Table): Lists {
  const groups = listsOf(project?.['dependency-groups']);
  const older = listOf(uv?.['dev-dependencies']);
  return older.length === 0
    ? groups
    : new Map([...groups, ['dev', [...(groups.get('dev') ?? []), ...older]]]);
}

function defaultGroups(uv: Table, groups: Lists): string[] {
  const chosen = uv?.['default-groups'];
  if (chosen === 'all') return [...groups.keys()];
  return chosen === undefined ? ['dev'] : stringsOf(chosen).map(normalized);
}

const firstIn = (lists: Lists, found: ReadonlySet<string>): string | undefined =>
  [...lists.keys()].find((name) => found.has(name));

/** The group or extra that `uv run` must name for a tool, or undefined where it needs none. */
function sourceOf(
  project: Table,
  tool: string,
): { readonly option: string; readonly name: string } | undefined {
  const uv = recordOf(recordOf(project?.tool)?.uv);
  const own = recordOf(project?.project);
  const groups = groupsOf(project, uv);
  const found = groupsWith(groups, tool);
  // uv installs the project's dependencies and its default groups by itself, and nothing else.
  const isThere =
    stringsOf(own?.dependencies).flatMap(requirementName).includes(tool) ||
    defaultGroups(uv, groups).some((name) => found.has(name));
  if (isThere) return undefined;
  const group = firstIn(groups, found);
  if (group !== undefined) return { option: '--group', name: group };
  const extras = listsOf(own?.['optional-dependencies']);
  const extra = firstIn(extras, groupsWith(extras, tool));
  return extra === undefined ? undefined : { option: '--extra', name: extra };
}

/**
 * What goes before a Python tool's command, such as `uv run --group test ` where only that group brings the tool.
 * Undefined where the name of the group or extra is not plain enough for a command.
 */
export function runPrefix(manager: PythonManager | null, project: Table, tool: string): string | undefined {
  if (manager !== 'uv') return manager === 'poetry' ? 'poetry run ' : '';
  const source = sourceOf(project, tool);
  if (source === undefined) return 'uv run ';
  return PLAIN_NAME.test(source.name) ? `uv run ${source.option} ${source.name} ` : undefined;
}
