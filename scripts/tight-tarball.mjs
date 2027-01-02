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
const HOOK = /^package\/dist\/hooks\/[^/]+\.mjs$/;
/**
 * The hooks in the order that packs best: all carry the same runtime, which gzip finds again only within 32 kB.
 * npm's alphabet puts the large guard-bash between them.
 */
export const HOOK_ORDER = [
  'design-values',
  'duplicates',
  'format-on-edit',
  'pre-compact',
  'session-start',
  'proof-stop',
  'memory-stop',
  'stop-check',
  'guard-secrets',
  'guard-bash',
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

/** Splits a tar archive into its files, each with its headers, and the zeros that end it. */
function tarFiles(tar) {
  const files = [];
  let start = 0;
  for (let at = 0; at < tar.length && tar[at] !== 0;) {
    if (tar.toString('latin1', at + 257, at + 262) !== 'ustar') throw new Error('npm packed no tar archive');
    const name = tar.toString('utf8', at, at + 100).split('\0', 1)[0];
    const size = parseInt(tar.toString('latin1', at + 124, at + 136), 8);
    const isFile = tar.toString('latin1', at + 156, at + 157) === '0';
    at += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
    // A header of another kind, such as one for a long name, describes the file behind it.
    if (!isFile) continue;
    files.push({ name, bytes: tar.subarray(start, at) });
    start = at;
  }
  return { files, end: tar.subarray(start) };
}

/**
 * Puts the hooks of a packed tar archive in `HOOK_ORDER`, where the first of them was; a hook the list lacks comes last.
 * No file changes, and every other one keeps its place.
 */
export function hooksInOrder(tar) {
  const { files, end } = tarFiles(tar);
  const place = ({ name }) => {
    const at = HOOK_ORDER.indexOf(path.posix.basename(name, '.mjs'));
    return at === -1 ? HOOK_ORDER.length : at;
  };
  const hooks = files.filter(({ name }) => HOOK.test(name)).toSorted((a, b) => place(a) - place(b));
  const first = files.findIndex(({ name }) => HOOK.test(name));
  const others = files.filter(({ name }) => !HOOK.test(name));
  const ordered = others.toSpliced(Math.max(first, 0), 0, ...hooks);
  return Buffer.concat([...ordered.map(({ bytes }) => bytes), end]);
}

/** Replaces the tarball npm packed by the tighter one, and returns its new size, integrity and shasum. */
export function tightenTarball(file) {
  const tight = tightGzip(gzipSync(hooksInOrder(gunzipSync(readFileSync(file)))));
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
