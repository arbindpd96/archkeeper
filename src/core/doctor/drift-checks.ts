import { contentHash } from '../hash.js';
import { entryHash, findEntry } from '../json-entries.js';
import { entryKey } from '../json-keys.js';
import { lenientRoot } from '../json.js';
import type { BlockEntry } from '../lock.js';
import { skillProblems } from '../skill-rules.js';
import { named, shown } from './fix-text.js';
import type { Found, Install } from './install.js';
import { kitBlocks, UPDATE } from './kit-fix.js';

/** What of the kit's text at one path is gone or changed; an empty name stands for the whole file. */
interface Drift {
  readonly path: string;
  readonly gone: readonly string[];
  readonly edited: readonly string[];
}

function driftOf(path: string, entries: Iterable<readonly [string, boolean | undefined]>): Drift {
  const all = [...entries];
  const those = (state: boolean | undefined): string[] =>
    all.filter(([, same]) => same === state).map(([name]) => name);
  return { path, gone: those(undefined), edited: those(false) };
}

/** Whether text is what the kit wrote or offered, or undefined when it is gone. */
function isKits({ base, pending }: BlockEntry, hash: string | undefined): boolean | undefined {
  if (base === null) return true;
  return hash === undefined ? undefined : hash === base || hash === pending;
}

function fileDrift({ lock, state, tree }: Install): Drift[] {
  const written = [...lock.files].filter(([path]) => tree.has(path));
  return written.map(([path, entry]) => {
    const found = state(path);
    if (found === undefined) return driftOf(path, [['', isKits(entry, undefined)]]);
    if (entry.strategy === 'create-only') return driftOf(path, []);
    return driftOf(path, [['', isKits(entry, found.kind === 'file' ? contentHash(found.content) : '')]]);
  });
}

function blockDrift({ lock, state, tree }: Install): Drift[] {
  return [...lock.blocks].map(([path, entries]) => {
    const found = state(path);
    if (found === undefined) return driftOf(path, [['', undefined]]);
    if (found.kind !== 'file') return driftOf(path, [['', false]]);
    const hashes = new Map(kitBlocks(path, found.content).map(({ id, hash }) => [id, hash]));
    const written = new Set(tree.get(path)?.map(({ blockId }) => blockId));
    return driftOf(
      path,
      [...entries]
        .filter(([id]) => written.has(id))
        .map(([id, entry]) => [id, isKits(entry, hashes.get(id))] as const),
    );
  });
}

function jsonDrift({ lock, state, gaps, tree }: Install): Drift[] {
  const told = new Set(gaps.map(({ key }) => key));
  return [...lock.json].map(([path, keys]) => {
    const found = state(path);
    if (found === undefined) return driftOf(path, [['', undefined]]);
    const root = found.kind === 'file' ? lenientRoot(found.content) : undefined;
    if (root === undefined) return driftOf(path, [['', false]]);
    const written = new Set(tree.get(path)?.flatMap((entry) => entry.keys ?? []));
    const entries = [...keys].filter(([key]) => written.has(key) && !told.has(key));
    return driftOf(
      path,
      entries.map(([key, base]) => {
        const entry = findEntry(root, entryKey(key), base);
        return [key, isKits({ base }, entry && entryHash(entry.node))] as const;
      }),
    );
  });
}

function gone(file: string, entries: readonly string[]): Found {
  const whole = entries[0] === '';
  return {
    id: 'INS-05',
    severity: 'warn',
    file,
    line: null,
    problem: whole
      ? 'the lock lists this file, but it is gone.'
      : `the lock lists ${named(entries)}, but this file no longer holds that.`,
    why: 'until update records the removal, the lock is wrong.',
    fix: `run ${UPDATE} to record the removal, or ${UPDATE} --restore ${shown(file)} to put it back.`,
  };
}

/**
 * Only a file that is the kit's alone may be deleted: a shared one holds the user's own text too. The render says which
 * it is, since the lock is untrusted (ADR-0014).
 */
function kitVersionFix({ tree }: Install, file: string, entries: readonly string[]): string {
  const restore = `run ${UPDATE} --restore ${shown(file)}`;
  const [kit] = tree.get(file) ?? [];
  const isBlock = kit?.blockId !== undefined;
  if (!isBlock && kit?.keys === undefined) return `to take the kit's version, delete yours and ${restore}`;
  if (entries[0] === '') return `for the kit's part, make it a regular text file again and ${restore}`;
  const kind = isBlock ? 'block' : 'entry';
  const markers = isBlock ? ', markers included,' : '';
  return entries.length === 1
    ? `to take the kit's version, delete only the ${kind} ${named(entries)}${markers} and ${restore}`
    : `to take the kit's version of one, delete only that ${kind}${markers} and ${restore}`;
}

function changedText({ tree }: Install, file: string, entries: readonly string[]): string {
  if (entries[0] === '') return 'this file is not as the kit wrote it.';
  if (entries.length === 1) return `${named(entries)} is not as the kit wrote it.`;
  const kinds = tree.get(file)?.[0]?.blockId === undefined ? 'entries' : 'blocks';
  return `the ${kinds} ${named(entries)} are not as the kit wrote them.`;
}

// Update merges into Markdown and blocks only; a script or a JSON entry stays as the user has it.
function keptBecause({ tree }: Install, file: string): string {
  const merges = file.endsWith('.md') || tree.get(file)?.[0]?.blockId !== undefined;
  return merges
    ? 'update keeps your changes and merges the kit’s later ones in where it can.'
    : 'update keeps your version, without the kit’s later changes.';
}

function edited(install: Install, file: string, entries: readonly string[]): Found {
  return {
    id: 'INS-05',
    severity: 'info',
    file,
    line: null,
    problem: changedText(install, file, entries),
    why: keptBecause(install, file),
    fix: `nothing is required; ${kitVersionFix(install, file, entries)}.`,
  };
}

function unowned({ lock, ownable }: Install, lockFile: string): Found[] {
  const paths = [...lock.files.keys(), ...lock.blocks.keys(), ...lock.json.keys()];
  const entries = (path: string): string[] => [
    ...(lock.blocks.get(path)?.keys() ?? []),
    ...(lock.json.get(path)?.keys() ?? []),
  ];
  const strange = [...new Set(paths)].filter(
    (path) => !ownable(path) && !entries(path).some((entry) => ownable(path, entry)),
  );
  if (strange.length === 0) return [];
  return [
    {
      id: 'INS-05',
      severity: 'info',
      file: lockFile,
      line: null,
      problem: `the lock lists ${named(strange)}, which no module of this kit writes, so doctor did not check it.`,
      why: 'another version of the kit wrote it, or someone changed the lock.',
      fix: 'compare lock.json with its history in git.',
    },
  ];
}

/**
 * INS-05: where the project and the lock disagree, a path at a time: what is gone, and what the user changed. A file
 * the kit retired is no drift, nor is what `reported` or a safety gap covers, nor a path no module could own.
 */
export function driftFindings(install: Install, reported: ReadonlySet<string>, lockFile: string): Found[] {
  const { tree } = install;
  const all = [...fileDrift(install), ...blockDrift(install), ...jsonDrift(install)];
  const found = all
    .filter(({ path }) => tree.has(path) && !reported.has(path))
    .flatMap(({ path, gone: missing, edited: other }) => [
      ...(missing.length > 0 ? [gone(path, missing)] : []),
      ...(other.length > 0 ? [edited(install, path, other)] : []),
    ]);
  return [...found, ...unowned(install, lockFile)];
}

function skillFinding(file: string, fix: string, isBroken: boolean): Found {
  return {
    id: 'INS-09',
    severity: 'warn',
    file,
    line: null,
    problem: isBroken
      ? 'this kit skill was changed, and has frontmatter or a command that the kit allows in no skill.'
      : 'the lock says the kit wrote this skill, but it writes another text.',
    why: 'Claude follows this text, and its frontmatter can let commands run without asking.',
    fix: `see in git who changed it, then ${fix}.`,
  };
}

function changedSkill(install: Install, file: string, base: string, text: string): Found | undefined {
  const { tree, lock, running, ownable } = install;
  const [kit] = tree.get(file) ?? [];
  const isBroken = skillProblems(text).length > 0;
  // A copy that stayed once the plugin brings the skills is still a skill Claude Code loads.
  if (kit === undefined) return isBroken && ownable(file) ? skillFinding(file, 'delete it', true) : undefined;
  const hash = contentHash(text);
  const isMoved = hash === base && lock.kit.version === running;
  if (hash === contentHash(kit.content) || (!isBroken && !isMoved)) return undefined;
  const fix = hash === base ? `run ${UPDATE}` : `delete it and run ${UPDATE} --restore ${shown(file)}`;
  return skillFinding(file, fix, isBroken);
}

/** INS-09: a kit skill that breaks the kit's own rules for skills, or that the lock vouches for and the kit does not write. */
export function skillFindings(install: Install): Found[] {
  return [...install.lock.files].flatMap(([file, { base }]) => {
    if (!file.endsWith('/SKILL.md') || base === null) return [];
    const found = install.state(file);
    return found?.kind === 'file' ? (changedSkill(install, file, base, found.content) ?? []) : [];
  });
}
