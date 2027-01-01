import { contentHash } from '../hash.js';
import { entryHash, findEntry } from '../json-entries.js';
import { entryKey } from '../json-keys.js';
import { lenientRoot } from '../json.js';
import { lockFilePath } from '../lock.js';
import { LOCKFILE_VERSION } from '../lock-schema.js';
import { configPath } from '../config.js';
import type { Brand } from '../brand.js';
import type { RenderedEntry } from '../render-tree.js';
import { toLf } from '../text.js';
import { named, shown } from './fix-text.js';
import type { Found, Install } from './install.js';
import { kitBlocks, UPDATE } from './kit-fix.js';

/** What `update` would do, as its plan says, and the text the kit makes from the project's own files. */
export interface Pending {
  /** The paths update would write. */
  readonly written: readonly string[];
  /** The commands and docs the kit lists in AGENTS.md, which change with package.json and the project's docs. */
  readonly fromProject: string;
  /** Whether a hook the settings run is gone, whose registration update would then remove. */
  readonly lacksHook: boolean;
  /** Whether the config is in an older format, which update migrates. */
  readonly oldConfig: boolean;
}

/** The lines the kit makes from the project's files: headings, a table, a list of docs, or that it found none. */
const FROM_PROJECT = /^(?:|## (?:Commands|Project docs)|\|.*|- `[^`]*`|No build, test or lint commands .*)$/;

/** Whether a block differs from the kit's only where the kit writes what it found in the project. */
function isProjectChange(body: string, kit: string, fromProject: string): boolean {
  const at = kit.indexOf(fromProject);
  if (at === -1) return false;
  const text = toLf(body);
  const after = kit.slice(at + fromProject.length);
  if (text.length < at + after.length || !text.startsWith(kit.slice(0, at)) || !text.endsWith(after)) {
    return false;
  }
  const own = text.slice(at, text.length - after.length);
  return own.split('\n').every((line) => FROM_PROJECT.test(line));
}

function blocksVouched(install: Install, file: string, text: string, fromProject: string): boolean {
  const kit = new Map(install.tree.get(file)?.map((entry) => [entry.blockId, entry.content]));
  const locked = install.lock.blocks.get(file);
  return kitBlocks(file, text).some(({ id, hash, body }) => {
    const content = kit.get(id);
    const isOnlyVouched =
      content !== undefined && locked?.get(id)?.base === hash && contentHash(content) !== hash;
    return isOnlyVouched && !isProjectChange(body, content, fromProject);
  });
}

function entriesVouched({ lock }: Install, file: string, text: string, kit: RenderedEntry): boolean {
  const [root, kitRoot] = [lenientRoot(text), lenientRoot(kit.content)];
  if (root === undefined || kitRoot === undefined) return false;
  return (kit.keys ?? []).some((name) => {
    const base = lock.json.get(file)?.get(name);
    const [own, kits] = [findEntry(root, entryKey(name), base), findEntry(kitRoot, entryKey(name))];
    if (own === undefined || kits === undefined || entryHash(own.node) !== base) return false;
    return entryHash(kits.node) !== base;
  });
}

/**
 * Whether the lock says that the kit wrote text here which this kit writes otherwise, for no reason a project file
 * gives: an older version wrote it, or someone changed the text and the lock, which is committed (ADR-0014).
 */
function isVouched(install: Install, file: string, fromProject: string): boolean {
  const entries = install.tree.get(file) ?? [];
  const found = install.state(file);
  const [first] = entries;
  if (first === undefined || found?.kind !== 'file') return false;
  if (first.strategy === 'blocks') return blocksVouched(install, file, found.content, fromProject);
  if (first.strategy === 'json') {
    return entries.some((entry) => entriesVouched(install, file, found.content, entry));
  }
  const hash = contentHash(found.content);
  const isAsLocked = install.lock.files.get(file)?.base === hash;
  return first.strategy === 'owned' && isAsLocked && hash !== contentHash(first.content);
}

function oldFormats({ lock }: Install, { oldConfig }: Pending, brand: Brand): string {
  const old = [
    ...(oldConfig ? [configPath(brand)] : []),
    ...(lock.lockfileVersion < LOCKFILE_VERSION ? [lockFilePath(brand)] : []),
  ];
  return old.length === 0 ? '' : `in an older format: ${named(old)}; `;
}

/**
 * INS-04: what update would do, one line for all of it, naming first each of the kit's records in an older format,
 * then the text that only the lock vouches for.
 */
export function updateFindings(install: Install, pending: Pending, brand: Brand): Found[] {
  const { lock, running } = install;
  const { version } = lock.kit;
  const { written, fromProject, lacksHook } = pending;
  if (written.length === 0 && version === running) return [];
  const paths = written.filter((file) => !file.startsWith(`${brand.stateDir}/`));
  const vouched = paths.filter((file) => isVouched(install, file, fromProject));
  const listed = [...new Set([...vouched, ...paths])];
  const older =
    version === running ? '' : `version ${shown(version)} wrote this install, and this is ${running}; `;
  const what =
    listed.length === 0
      ? 'only the kit’s own records'
      : `${String(listed.length)} ${listed.length === 1 ? 'path' : 'paths'}: ${named(listed)}`;
  const first = lacksHook ? 'first put back each hook that is gone, as INS-08 says; then ' : '';
  return [
    {
      id: 'INS-04',
      severity: vouched.length > 0 ? 'warn' : 'info',
      file: lockFilePath(brand),
      line: null,
      problem: `${older}${oldFormats(install, pending, brand)}update would change ${what}.`,
      why: 'the kit, its config or the project changed since the last update, or someone changed the kit’s text and the lock.',
      fix: `${first}run ${UPDATE} --dry-run to see the changes, then ${UPDATE}.`,
    },
  ];
}
