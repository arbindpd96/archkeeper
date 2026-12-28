import {
  type LocatedImport,
  type LocatedImports,
  locatedImports,
  MEMORY_FILE_BYTES,
} from '../memory-imports.js';
import { toLf } from '../text.js';
import type { FindTarget, Target } from './import-target.js';
import type { FolderView, MemoryView } from './view.js';

/** An import with where it leads. */
export interface FoundImport {
  readonly import: LocatedImport;
  readonly target: Target;
}

/** Why a memory file has no text to read: over 4 MiB, saved as UTF-16, not UTF-8, or refused by the view. */
export type FileProblem = 'oversized' | 'utf16' | 'not-utf8' | 'unreadable';

/** A memory file as doctor could read it. */
export interface MemoryFile {
  readonly path: string;
  /** Its text, or `''` when it has a problem. */
  readonly text: string;
  /** Its text with LF line ends, which the offsets of its imports count in. */
  readonly lfText: string;
  readonly problem?: FileProblem;
  /** What {@link locatedImports} says of its text; undefined when it has a problem. */
  readonly reading?: LocatedImports;
  /** Its imports in the file's order; none when they could not be read. */
  readonly imports: readonly FoundImport[];
}

const UTF16_SAMPLE = 512;

function isUtf16(bytes: Uint8Array): boolean {
  const [first, second] = bytes;
  if ((first === 0xff && second === 0xfe) || (first === 0xfe && second === 0xff)) return true;
  const sample = bytes.subarray(0, Math.min(UTF16_SAMPLE, bytes.length - (bytes.length % 2)));
  const zeros = (side: number): number =>
    sample.filter((byte, index) => index % 2 === side && byte === 0).length;
  const [even, odd] = [zeros(0), zeros(1)];
  // Mostly, not only: a character outside Latin-1 has no zero byte.
  return Math.max(even, odd) * 4 > sample.length && Math.min(even, odd) * 8 < Math.max(even, odd);
}

/** Reads a memory file's text from a view, or says why there is none. */
export function memoryText(view: FolderView, path: string): string | { readonly problem: FileProblem } {
  if ((view.size(path) ?? 0) > MEMORY_FILE_BYTES) return { problem: 'oversized' };
  const bytes = view.bytes(path);
  if (bytes === undefined) return { problem: 'unreadable' };
  if (isUtf16(bytes)) return { problem: 'utf16' };
  return view.read(path) ?? { problem: 'not-utf8' };
}

/** Reads the project's memory files by real path, each once. */
export function memoryFiles(view: MemoryView, find: FindTarget): (path: string) => MemoryFile {
  const known = new Map<string, MemoryFile>();
  const read = (path: string): MemoryFile => {
    const text = memoryText(view, path);
    if (typeof text !== 'string') return { path, text: '', lfText: '', problem: text.problem, imports: [] };
    const reading = locatedImports(text);
    const found = reading.kind === 'read' ? reading.imports : [];
    const imports = found.map((one) => ({ import: one, target: find(path, one.path) }));
    return { path, text, lfText: toLf(text), reading, imports };
  };
  return (path) => {
    const file = known.get(path) ?? read(path);
    known.set(path, file);
    return file;
  };
}
