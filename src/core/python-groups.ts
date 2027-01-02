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

/** Whether a group, or one that it includes, brings the package. */
function brings(lists: Lists, name: string, tool: string): boolean {
  const names = new Set([name]);
  // A set that grows while it is read, so that groups which include each other end.
  for (const next of names) {
    const list = lists.get(next) ?? [];
    if (stringsOf(list).flatMap(requirementName).includes(tool)) return true;
    for (const entry of list) {
      const included = recordOf(entry)?.['include-group'];
      if (typeof included === 'string') names.add(normalized(included));
    }
  }
  return false;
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

const firstWith = (lists: Lists, tool: string): string | undefined =>
  [...lists.keys()].find((name) => brings(lists, name, tool));

/** The group or extra that `uv run` must name for a tool, or undefined where it needs none. */
function sourceOf(
  project: Table,
  tool: string,
): { readonly option: string; readonly name: string } | undefined {
  const uv = recordOf(recordOf(project?.tool)?.uv);
  const own = recordOf(project?.project);
  const groups = groupsOf(project, uv);
  // uv installs the project's dependencies and its default groups by itself, and nothing else.
  const isThere =
    stringsOf(own?.dependencies).flatMap(requirementName).includes(tool) ||
    defaultGroups(uv, groups).some((name) => brings(groups, name, tool));
  if (isThere) return undefined;
  const group = firstWith(groups, tool);
  if (group !== undefined) return { option: '--group', name: group };
  const extra = firstWith(listsOf(own?.['optional-dependencies']), tool);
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
