import path from 'node:path';
import { contentHash } from '../core/hash.js';
import type { Lock } from '../core/lock.js';
import type { RenderTree } from '../core/render-tree.js';
import { frontmatterOf } from '../core/skill-rules.js';
import { type SlashClash, slashNameAt } from '../core/slash-skills.js';
import { realOrUndefined } from '../system/project.js';
import { textAt } from './init-run.js';
import { lstatOrUndefined, regularFiles } from './project-files.js';

const SKILLS = '.claude/skills';

interface Place {
  readonly rootReal: string;
  readonly tree: RenderTree;
  readonly lock: Lock | undefined;
}

/** The tree without the skills whose name the user took first, and every clash found. */
export interface SettledSlashNames {
  readonly tree: RenderTree;
  readonly clashes: readonly SlashClash[];
}

function absolute(rootReal: string, file: string): string {
  return path.join(rootReal, ...file.split('/'));
}

function isKits({ lock }: Place, file: string): boolean {
  return typeof lock?.files.get(file)?.base === 'string';
}

// A file with the kit's very text is the kit's, such as after a lost lock, and so is one a linked folder shows twice.
function isOwnAtPath(place: Place, file: string): boolean {
  const { rootReal, tree } = place;
  if (isKits(place, file) || lstatOrUndefined(absolute(rootReal, file)) === undefined) return false;
  const twin = file.replace('.agents/', '.claude/');
  const isLinked = realOrUndefined(absolute(rootReal, file)) === realOrUndefined(absolute(rootReal, twin));
  if (twin !== file && isLinked) return false;
  const text = textAt(rootReal, file);
  return text === undefined || contentHash(text) !== contentHash(tree.get(file)?.[0]?.content ?? '');
}

/** The user's own project skills by the name in their frontmatter, which Claude Code takes as a command too. */
function namedSkills(place: Place): Map<string, string> {
  const files = regularFiles(
    place.rootReal,
    SKILLS,
    'read for the plan',
    (child) => child.split('/').length > 3,
  );
  const theirs = files.filter(
    (file) => file.endsWith('/SKILL.md') && !place.tree.has(file) && !isKits(place, file),
  );
  return new Map(
    theirs.flatMap((file) => {
      const name = frontmatterOf(textAt(place.rootReal, file) ?? '')?.get('name');
      return typeof name === 'string' ? [[name.replace(/^["']|["']$/g, ''), file] as const] : [];
    }),
  );
}

function clashAt(
  place: Place,
  kitFile: string,
  name: string,
  named: ReadonlyMap<string, string>,
): SlashClash | undefined {
  const command = `.claude/commands/${name}.md`;
  const hasCommand = lstatOrUndefined(absolute(place.rootReal, command)) !== undefined;
  const beside = kitFile.startsWith(`${SKILLS}/`) ? (hasCommand ? command : named.get(name)) : undefined;
  const file = isOwnAtPath(place, kitFile) ? kitFile : beside;
  return file === undefined ? undefined : { name, file, kitFile, hasBoth: isKits(place, kitFile) };
}

/**
 * Leaves out of the tree each short slash command that the project has already, as a command or a skill of its own: a
 * kit skill of that name would hide it. One the kit wrote before stays, as does the path `--restore` names.
 */
export function settleSlashNames(
  rootReal: string,
  tree: RenderTree,
  lock: Lock | undefined,
  restore?: string,
): SettledSlashNames {
  const place = { rootReal, tree, lock };
  const removed = new Set(lock?.removed.map((one) => one.path));
  const files = [...tree.keys()].filter((file) => slashNameAt(file) !== undefined && !removed.has(file));
  if (files.length === 0) return { tree, clashes: [] };
  const named = namedSkills(place);
  const clashes = files.flatMap((file) => clashAt(place, file, slashNameAt(file) ?? '', named) ?? []);
  const out = new Set(
    clashes.filter(({ kitFile, hasBoth }) => !hasBoth && kitFile !== restore).map((one) => one.kitFile),
  );
  return { tree: new Map([...tree].filter(([file]) => !out.has(file))), clashes };
}

/** What init and update say of each short slash command that is the user's own, so that the kit leaves out its skill. */
export function clashWarnings(clashes: readonly SlashClash[]): string[] {
  return clashes
    .filter(({ hasBoth }) => !hasBoth)
    .map(
      ({ name, file }) =>
        `${file} is your own /${name}, so the kit leaves out its /${name}, though its texts still name it; rename yours and run update to get the kit's`,
    );
}
