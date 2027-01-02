import { homedir, hostname, tmpdir } from 'node:os';
import path from 'node:path';
import { isRecord } from '../../src/core/text.js';
import { REPO } from './project.js';
import type { Project } from './types.js';

const USER_FOLDER = /(?:\/(?:Users|home)\/|[A-Za-z]:[\\/]+Users[\\/]+)[^\\/\s"'`:;,<>|]+/g;
// A shorter name could be an ordinary word of the conversation.
const SHORTEST_HOST = 6;

// As it is, with the slashes of a URL, and inside JSON that a text quotes.
const spellings = (folder: string): string[] => [
  folder,
  folder.replaceAll('\\', '/'),
  folder.replaceAll('\\', '\\\\'),
];

// Claude Code names a project's folder in the home folder after its path, with a dash for every other character.
const dashed = (folder: string): string => folder.replaceAll(/[^A-Za-z0-9]/g, '-');

function namesOf({ dir, env }: Project): (readonly [string, string])[] {
  const own: (readonly [string, string])[] = [
    [dir, '<project>'],
    [env.HOME ?? '', '<home>'],
    [path.dirname(dir), '<work>'],
    [REPO, '<harness>'],
    [homedir(), '<user>'],
  ];
  const all: (readonly [string, string])[] = [
    ...own.flatMap(([folder, name]) => spellings(folder).map((text) => [text, name] as const)),
    ...own.map(([folder, name]) => [dashed(folder), name] as const),
    ...spellings(tmpdir()).map((text) => [text, '<temp>'] as const),
    [path.dirname(process.execPath), '<node>'],
    [hostname().length >= SHORTEST_HOST ? hostname() : '', '<machine>'],
  ];
  // The longest first, since the project lies in the folder for temporary files. Nothing shorter than `/tmp` is a name.
  return all.filter(([text]) => text.length >= '/tmp'.length).sort(([a], [b]) => b.length - a.length);
}

/** Returns what puts a plain name such as `<project>` in place of every path of this machine, and of its own name. */
export function withoutMachine(project: Project): (text: string) => string {
  const names = namesOf(project);
  return (text) =>
    names.reduce((left, [found, name]) => left.replaceAll(found, name), text).replace(USER_FOLDER, '<user>');
}

/** Changes every text in a JSON value, property names included. */
export function mapTexts(value: unknown, change: (text: string) => string): unknown {
  if (typeof value === 'string') return change(value);
  if (Array.isArray(value)) return value.map((item) => mapTexts(item, change));
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, item]) => [change(name), mapTexts(item, change)]),
  );
}
