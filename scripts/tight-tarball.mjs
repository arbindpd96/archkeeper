import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { crc32, gunzipSync, gzipSync, inflateRawSync } from 'node:zlib';
import { exitWith, npm } from './lib.mjs';

const STRONGEST = 12;
// Deflate, no name, no time, strongest level, unknown system: the same bytes on every machine and in every run.
const GZIP_HEADER = Buffer.from([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 2, 0xff]);

const BLOCK = 512;
/**
 * The order of the files that packs best: gzip finds a text again only within 32 kB, so files that share text go together.
 * A file without a line stands where `*` is, in npm's order.
 */
export const ORDER = [
  'LICENSE',
  'dist/THIRD_PARTY_LICENSES.md',
  'schema/config.schema.json',
  'schema/lock.schema.json',
  'schema/module.schema.json',
  'schema/report.schema.json',
  '*',
  'dist/hooks/design-values.mjs',
  'dist/hooks/duplicates.mjs',
  'dist/hooks/format-on-edit.mjs',
  'dist/hooks/pre-compact.mjs',
  'dist/hooks/session-start.mjs',
  'dist/hooks/proof-stop.mjs',
  'dist/hooks/memory-stop.mjs',
  'dist/hooks/stop-check.mjs',
  'dist/hooks/guard-secrets.mjs',
  'dist/hooks/guard-bash.mjs',
];

/**
 * Starts libdeflate from its WebAssembly file alone, so the package's own JavaScript never runs.
 * The module can call only an empty function, so it reaches no file, no network and nothing of Node.js.
 */
function loadLibdeflate() {
  const file = createRequire(import.meta.url).resolve('libdeflate-wasm/libdeflate.wasm');
  const imports = { env: { emscripten_notify_memory_growth: () => undefined } };
  const { exports } = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(file)), imports);
  exports._initialize();
  return exports;
}

/** Compresses `bytes` to a raw deflate stream. The instance is used once, so nothing is freed. */
function strongDeflate(bytes) {
  const wasm = loadLibdeflate();
  const compressor = wasm.libdeflate_alloc_compressor(STRONGEST);
  const room = wasm.libdeflate_deflate_compress_bound(compressor, bytes.length);
  const input = wasm.malloc(Math.max(bytes.length, 1));
  const output = wasm.malloc(room);
  if ([compressor, input, output].includes(0)) throw new Error('libdeflate ran out of memory');
  new Uint8Array(wasm.memory.buffer, input, bytes.length).set(bytes);
  const size = wasm.libdeflate_deflate_compress(compressor, input, bytes.length, output, room);
  return Buffer.from(new Uint8Array(wasm.memory.buffer, output, size));
}

/** Whether Node.js's own zlib reads exactly `bytes` from `stream`, with nothing left behind them. */
function holds(stream, bytes) {
  const { buffer, engine } = inflateRawSync(stream, { info: true, maxOutputLength: bytes.length + 1 });
  return buffer.equals(bytes) && engine.bytesWritten === stream.length;
}

/**
 * Compresses the content of a gzip file again, better.
 * Throws unless Node.js's own zlib reads the same bytes from the result, so a faulty compressor cannot change a package.
 */
export function tightGzip(gzipped, deflate = strongDeflate) {
  const bytes = gunzipSync(gzipped);
  const stream = deflate(bytes);
  if (!holds(stream, bytes)) throw new Error('the stronger compressor changed the content');
  const trailer = Buffer.alloc(8);
  trailer.writeUInt32LE(crc32(bytes), 0);
  trailer.writeUInt32LE(bytes.length, 4);
  const tight = Buffer.concat([GZIP_HEADER, stream, trailer]);
  if (!gunzipSync(tight).equals(bytes)) throw new Error('the new gzip file does not hold the same content');
  return tight;
}

/** Splits a tar archive into its files, each with its header, and the zeros that end it. Throws on all but plain files. */
function tarFiles(tar) {
  const files = [];
  let at = 0;
  while (at < tar.length && tar[at] !== 0) {
    const field = (start, end) => tar.toString('latin1', at + start, at + end).split('\0', 1)[0];
    const end = at + BLOCK + Math.ceil(parseInt(field(124, 136), 8) / BLOCK) * BLOCK;
    if (field(257, 262) !== 'ustar' || field(156, 157) !== '0' || !(end <= tar.length)) {
      throw new Error('npm packed something else than a tar archive of plain files');
    }
    files.push({ name: field(0, 100).replace('package/', ''), bytes: tar.subarray(at, end) });
    at = end;
  }
  return { files, end: tar.subarray(at) };
}

/** Throws unless two tar archives hold the same files, each with the same header and content, in any order. */
export function assertSameFiles(before, after) {
  const [given, made] = [before, after].map((tar) => {
    const { files, end } = tarFiles(tar);
    return Buffer.concat([...files.map(({ bytes }) => bytes).sort(Buffer.compare), end]);
  });
  if (!given.equals(made)) throw new Error('the new order changed what the package holds');
}

/** Puts the files of a tar archive in `order`, and proves that each is still there, byte for byte. */
export function placedTar(tar, order = ORDER) {
  const { files, end } = tarFiles(tar);
  const placeOf = ({ name }) => order.indexOf(order.includes(name) ? name : '*');
  const placed = files.toSorted((a, b) => placeOf(a) - placeOf(b)).map(({ bytes }) => bytes);
  const result = Buffer.concat([...placed, end]);
  assertSameFiles(tar, result);
  return result;
}

/** Replaces the tarball npm packed by the tighter one, and returns its new size, integrity and shasum. */
export function tightenTarball(file) {
  const tight = tightGzip(gzipSync(placedTar(gunzipSync(readFileSync(file)))));
  writeFileSync(file, tight);
  return {
    size: tight.length,
    integrity: `sha512-${createHash('sha512').update(tight).digest('base64')}`,
    shasum: createHash('sha1').update(tight).digest('hex'),
  };
}

// npm 10 can print lifecycle-script output (with no trailing newline) before the JSON, so find where the array opens.
function parsePackOutput(stdout) {
  const start = stdout.search(/\[\s*[{\]]/);
  if (start === -1) exitWith(`npm pack printed no JSON:\n${stdout.slice(0, 500)}`, 1);
  return JSON.parse(stdout.slice(start));
}

/**
 * Packs the package in `root` into `destination` as a release does.
 * Returns npm's report with the tarball's `path`; size and digests are those of the tighter tarball.
 */
export function packTight(root, destination, nextStep) {
  mkdirSync(destination, { recursive: true });
  const args = ['pack', '--ignore-scripts', '--json', '--pack-destination', path.resolve(destination)];
  const [packed] = parsePackOutput(npm(args, { cwd: root, nextStep }));
  const file = path.resolve(destination, packed.filename);
  return { ...packed, ...tightenTarball(file), path: file };
}
