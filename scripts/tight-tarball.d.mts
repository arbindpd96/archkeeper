/** What identifies a tarball: its size in bytes and its two digests, as npm writes them. */
export interface TarballFacts {
  readonly size: number;
  readonly integrity: string;
  readonly shasum: string;
}

/**
 * Compresses the content of a gzip file again, better, and throws unless Node.js's own zlib reads the same bytes from
 * the result. `deflate` stands in for the compressor in tests.
 */
export declare function tightGzip(gzipped: Uint8Array, deflate?: (bytes: Buffer) => Buffer): Buffer;

/** Replaces the tarball npm packed by the tighter one, and returns its new facts. */
export declare function tightenTarball(file: string): TarballFacts;
