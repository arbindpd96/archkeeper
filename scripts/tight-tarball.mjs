import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { crc32, gunzipSync, inflateRawSync } from 'node:zlib';
import { exitWith, npm } from './lib.mjs';

const STRONGEST = 12;
// Deflate, no name, no time, strongest level, unknown system: the same bytes on every machine and in every run.
const GZIP_HEADER = Buffer.from([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 2, 0xff]);

/**
 * Starts libdeflate from its WebAssembly file alone. The package's own JavaScript never runs, and the only thing the
 * module can call is an empty function, so it reaches no file, no network and nothing of Node.js.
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
 * Compresses the content of a gzip file again, better. It throws unless Node.js's own zlib reads the same bytes from
 * the result, so the compressor (`deflate`) can change the size of a package but never what is in it.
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

/** Replaces the tarball npm packed by the tighter one, and returns its new size, integrity and shasum. */
export function tightenTarball(file) {
  const tight = tightGzip(readFileSync(file));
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
 * Packs the package in `root` into `destination` as a release does. Returns what `npm pack --json` reports, with the
 * size, integrity and shasum of the tighter tarball in place of npm's own, and the tarball's `path`.
 */
export function packTight(root, destination, nextStep) {
  mkdirSync(destination, { recursive: true });
  const args = ['pack', '--ignore-scripts', '--json', '--pack-destination', path.resolve(destination)];
  const [packed] = parsePackOutput(npm(args, { cwd: root, nextStep }));
  const file = path.resolve(destination, packed.filename);
  return { ...packed, ...tightenTarball(file), path: file };
}
