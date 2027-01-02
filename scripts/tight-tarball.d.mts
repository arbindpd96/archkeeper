/** What identifies a tarball: its size in bytes and its two digests, as npm writes them. */
export interface TarballFacts {
  readonly size: number;
  readonly integrity: string;
  readonly shasum: string;
}

/** The names of the hooks in the order that packs best. */
export declare const HOOK_ORDER: readonly string[];

/**
 * Compresses the content of a gzip file again, better.
 * Throws unless Node.js's own zlib reads the same bytes from the result. Only tests give their own `deflate`.
 */
export declare function tightGzip(gzipped: Uint8Array, deflate?: (bytes: Buffer) => Buffer): Buffer;

/** Puts the hooks of a packed tar archive in `HOOK_ORDER`, and changes nothing else. */
export declare function hooksInOrder(tar: Buffer): Buffer;

/** Replaces the tarball npm packed by the tighter one, and returns its new facts. */
export declare function tightenTarball(file: string): TarballFacts;
