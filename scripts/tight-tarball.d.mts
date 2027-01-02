/** What identifies a tarball: its size in bytes and its two digests, as npm writes them. */
export interface TarballFacts {
  readonly size: number;
  readonly integrity: string;
  readonly shasum: string;
}

/** The order of the files that packs best; a file without a line stands where `*` is. */
export declare const ORDER: readonly string[];

/**
 * Compresses the content of a gzip file again, better.
 * Throws unless Node.js's own zlib reads the same bytes from the result. Only tests give their own `deflate`.
 */
export declare function tightGzip(gzipped: Uint8Array, deflate?: (bytes: Buffer) => Buffer): Buffer;

/** Throws unless two tar archives hold the same files, each with the same header and content, in any order. */
export declare function assertSameFiles(before: Buffer, after: Buffer): void;

/** Puts the files of a tar archive in `order`, and proves that each is still there. Only tests give their own `order`. */
export declare function placedTar(tar: Buffer, order?: readonly string[]): Buffer;

/** Replaces the tarball npm packed by the tighter one, and returns its new facts. */
export declare function tightenTarball(file: string): TarballFacts;
