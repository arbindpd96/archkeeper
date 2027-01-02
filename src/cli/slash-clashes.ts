import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { contentHash } from '../core/hash.js';
import type { Lock } from '../core/lock.js';
import { isOwnText } from '../core/merge3/own-text.js';
import type { RenderTree } from '../core/render-tree.js';
import { frontmatterOf } from '../core/skill-rules.js';
import { formerName, SLASH, type SlashNames } from '../core/slash-names.js';
import { type SlashClash, slashNameAt } from '../core/slash-skills.js';
import { realOrUndefined } from '../system/project.js';
import { blobNames, previousLocks } from './install.js';
import { lstatOrUndefined, regularFiles, textAt } from './project-files.js';
import type { Run } from './run.js';

const SKILLS = '.claude/skills';

interface Place {
  readonly rootReal: string;
  readonly tree: RenderTree;
  readonly locks: readonly Lock[];
  /** The hashes of the texts the kit keeps as what it wrote, which vouch for a file when the lock is lost. */
  readonly bases: ReadonlySet<string>;
  /** The kit's text at a path, under the short names and under the old ones. */
  readonly kitText: (file: string) => string | undefined;
}

/** What the caller knows already: the sides of the lock, and the path `--restore` names. */
interface Known {
  readonly locks?: readonly Lock[] | undefined;
  readonly restore?: string | undefined;
}

/** The tree with a free name for each slash command, and every clash found. */
export interface SettledSlashNames {
  readonly tree: RenderTree;
  readonly clashes: readonly SlashClash[];
}

function absolute(rootReal: string, file: string): string {
  return path.join(rootReal, ...file.split('/'));
}

// After a lost lock only the text tells whose a file is. The first update drops the base copies that no lock names.
// So the next one needs the kit's own text, which also knows a file of an older kit or one the user changed.
function isKitText({ rootReal, bases, kitText }: Place, file: string): boolean {
  const text = textAt(rootReal, file);
  if (text === undefined) return false;
  const kits = kitText(file);
  return bases.has(contentHash(text)) || (kits !== undefined && !isOwnText(kits, text));
}

function isKits(place: Place, file: string): boolean {
  const isRecorded = place.locks.some((lock) => typeof lock.files.get(file)?.base === 'string');
  return isRecorded || isKitText(place, file);
}

// A file that a linked folder shows twice is no second one.
function isOwnAtPath(place: Place, file: string): boolean {
  const { rootReal } = place;
  if (lstatOrUndefined(absolute(rootReal, file)) === undefined || isKits(place, file)) return false;
  const twin = file.replace('.agents/', '.claude/');
  const isLinked = realOrUndefined(absolute(rootReal, file)) === realOrUndefined(absolute(rootReal, twin));
  return twin === file || !isLinked;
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

/** The user's file that has the command `name` which the kit would write at `kitFile`. */
function ownFile(
  place: Place,
  kitFile: string,
  name: string,
  named: ReadonlyMap<string, string>,
): string | undefined {
  if (isOwnAtPath(place, kitFile)) return kitFile;
  if (!kitFile.startsWith(`${SKILLS}/`)) return undefined;
  const command = `.claude/commands/${name}.md`;
  const hasCommand = lstatOrUndefined(absolute(place.rootReal, command)) !== undefined;
  return hasCommand ? command : named.get(name);
}

// One name for the command in every folder, so that the kit's texts name it right: a kit skill that is there keeps it.
function nameInstead(
  place: Place,
  name: string,
  kitFiles: readonly string[],
  named: ReadonlyMap<string, string>,
): string | undefined {
  const former = formerName(name);
  if (former === undefined || kitFiles.some((file) => isKits(place, file))) return undefined;
  const isFree = kitFiles.every((file) => {
    const other = file.replace(`/${name}/`, `/${former}/`);
    return ownFile(place, other, former, named) === undefined;
  });
  return isFree ? former : undefined;
}

function clashesOf(place: Place, files: readonly string[]): SlashClash[] {
  const named = namedSkills(place);
  return files.flatMap((kitFile) => {
    const name = slashNameAt(kitFile) ?? '';
    const file = ownFile(place, kitFile, name, named);
    if (file === undefined) return [];
    const kitFiles = files.filter((one) => slashNameAt(one) === name);
    const instead = nameInstead(place, name, kitFiles, named);
    const clash = { name, file, kitFile, hasBoth: isKits(place, kitFile) };
    return [instead === undefined ? clash : { ...clash, instead }];
  });
}

function kitTexts(tree: RenderTree, render: (slash: SlashNames) => RenderTree): Place['kitText'] {
  const formerNames = Object.entries(SLASH).map(([key, name]) => [key, formerName(name) ?? name] as const);
  let former: RenderTree | undefined;
  return (file) => {
    const now = tree.get(file);
    if (now !== undefined) return now[0]?.content;
    former ??= render({ ...SLASH, ...Object.fromEntries(formerNames) });
    return former.get(file)?.[0]?.content;
  };
}

/**
 * Renders the tree with a name for each slash command that is free in the project.
 * Where the user's own has the short name, the kit's keeps its old one. Where that is taken too, the kit leaves it out.
 * One the kit wrote before under the short name stays, as does the path `--restore` names.
 */
export function settleSlashNames(
  run: Pick<Run, 'rootReal' | 'brand' | 'kit'>,
  render: (slash: SlashNames) => RenderTree,
  { locks = previousLocks(run.rootReal, run.kit, run.brand), restore }: Known = {},
): SettledSlashNames {
  const { rootReal } = run;
  const tree = render(SLASH);
  const removed = new Set(locks.flatMap((lock) => lock.removed.map((one) => one.path)));
  const files = [...tree.keys()].filter((file) => slashNameAt(file) !== undefined && !removed.has(file));
  if (files.length === 0) return { tree, clashes: [] };
  const bases = blobNames(rootReal, run.brand);
  const clashes = clashesOf({ rootReal, tree, locks, bases, kitText: kitTexts(tree, render) }, files);
  const moved = clashes.filter(({ hasBoth, kitFile }) => !hasBoth && kitFile !== restore);
  if (moved.length === 0) return { tree, clashes };
  const instead = new Map(moved.map((clash) => [clash.name, clash.instead ?? clash.name]));
  const names = Object.entries(SLASH).map(([key, name]) => [key, instead.get(name) ?? name] as const);
  const out = new Set(moved.map((clash) => clash.kitFile));
  const settled = render({ ...SLASH, ...Object.fromEntries(names) });
  return { tree: new Map([...settled].filter(([file]) => !out.has(file))), clashes };
}

/** What init and update say of each short slash command that is the user's own. */
export function clashWarnings(clashes: readonly SlashClash[], { displayName: kit }: Brand): string[] {
  return clashes
    .filter(({ hasBoth }) => !hasBoth)
    .map(({ name, file, instead }) =>
      instead === undefined
        ? `${file} is your own /${name}, so ${kit} leaves out its /${name}, though its texts still name it; rename yours and run update to get ${kit}'s`
        : `${file} is your own /${name}, so ${kit}'s is called /${instead} here; rename yours and run update to get the short name`,
    );
}
