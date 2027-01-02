import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateRawSync, gunzipSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { HOOK_ORDER, hooksInOrder, tightenTarball, tightGzip } from '../scripts/tight-tarball.mjs';
import { REPO_ROOT, runScript, tempDir, writeFiles } from './helpers.js';

/** The one part of WebAssembly used here, which neither `@types/node` nor this project's `lib` declares. */
interface WithWebAssembly {
  readonly WebAssembly: {
    readonly Module: { new (bytes: Uint8Array): object; imports(module: object): object[] };
  };
}

const SOURCE = readFileSync(path.join(REPO_ROOT, 'package-lock.json'));
const NPM_LIKE = gzipSync(SOURCE, { level: 9 });

describe('tightGzip', () => {
  it('makes a smaller file with the same content', () => {
    const tight = tightGzip(NPM_LIKE);
    expect(tight.length).toBeLessThan(NPM_LIKE.length);
    expect(gunzipSync(tight).equals(SOURCE)).toBe(true);
  });

  it('gives the same bytes in every run, however the input was compressed, with a fixed header', () => {
    const tight = tightGzip(NPM_LIKE);
    expect(tightGzip(gzipSync(SOURCE, { level: 1 })).equals(tight)).toBe(true);
    expect(tightGzip(tight).equals(tight)).toBe(true);
    expect(tight.subarray(0, 10).toString('hex')).toBe('1f8b08000000000002ff');
  });

  // Pinned, so a run on another system or Node.js version that gives other bytes fails here, not in a release.
  it('gives these very bytes on every system', () => {
    const text = Array.from({ length: 2_000 }, (_, index) => `line ${String((index * 7919) % 1000)}\n`);
    const sha256 = createHash('sha256')
      .update(tightGzip(gzipSync(text.join(''))))
      .digest('hex');
    expect(sha256).toBe('2a510255928df5e0e510fe6efeb663464ab414a946b77e87bc627b6aaa3efa09');
  });

  it('handles an empty file', () => {
    expect(gunzipSync(tightGzip(gzipSync(''))).length).toBe(0);
  });

  it.each<[string, (bytes: Buffer) => Buffer]>([
    ['changes a byte', (bytes) => deflateRawSync(Buffer.concat([Buffer.from('X'), bytes.subarray(1)]))],
    ['leaves the end out', (bytes) => deflateRawSync(bytes.subarray(0, -1))],
    ['adds content', (bytes) => deflateRawSync(Buffer.concat([bytes, Buffer.from('more')]))],
    ['puts bytes behind the stream', (bytes) => Buffer.concat([deflateRawSync(bytes), Buffer.from('more')])],
    ['puts a second gzip file behind it', (bytes) => Buffer.concat([deflateRawSync(bytes), NPM_LIKE])],
    ['cuts its stream short', (bytes) => deflateRawSync(bytes).subarray(0, -20)],
    ['returns nothing', () => Buffer.alloc(0)],
  ])('throws when the compressor %s', (_name, deflate) => {
    expect(() => tightGzip(NPM_LIKE, deflate)).toThrow();
  });
});

describe('the compressor', () => {
  it('is a WebAssembly file that can call nothing but one empty function', () => {
    const file = path.join(REPO_ROOT, 'node_modules/libdeflate-wasm/dist/libdeflate.wasm');
    const { WebAssembly } = globalThis as unknown as WithWebAssembly;
    expect(WebAssembly.Module.imports(new WebAssembly.Module(readFileSync(file)))).toEqual([
      { module: 'env', name: 'emscripten_notify_memory_growth', kind: 'function' },
    ]);
  });

  it('is pinned to one version, and only its WebAssembly file is used', () => {
    const { devDependencies } = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
      devDependencies: Record<string, string>;
    };
    expect(devDependencies['libdeflate-wasm']).toMatch(/^\d+\.\d+\.\d+$/);
    const script = readFileSync(path.join(REPO_ROOT, 'scripts/tight-tarball.mjs'), 'utf8');
    expect(script).not.toMatch(/from 'libdeflate-wasm|import\('/);
  });
});

/** A tar archive as npm writes one, with a header of its own for a name of over 100 characters. */
function tarOf(files: Readonly<Record<string, string>>): Buffer {
  const entry = (name: string, text: string, type: string): Buffer => {
    const header = Buffer.alloc(512);
    header.write(name.slice(0, 100), 0);
    header.write(`${Buffer.byteLength(text).toString(8).padStart(11, '0')}\0`, 124);
    header.write(type, 156);
    header.write('ustar\0', 257);
    const body = Buffer.alloc(Math.ceil(Buffer.byteLength(text) / 512) * 512);
    body.write(text);
    return Buffer.concat([header, body]);
  };
  const entries = Object.entries(files).flatMap(([name, text]) => [
    ...(name.length > 100 ? [entry('PaxHeader/long', `path=${name}\n`, 'x')] : []),
    entry(name, text, '0'),
  ]);
  return Buffer.concat([...entries, Buffer.alloc(1024)]);
}

describe('the order of the hooks', () => {
  const hook = (name: string): string => `package/dist/hooks/${name}.mjs`;
  const long = `package/docs/${'a'.repeat(100)}.md`;

  it('names each hook the kit builds once', () => {
    const built = readdirSync(path.join(REPO_ROOT, 'src/hooks')).filter((name) => name.endsWith('.ts'));
    expect([...HOOK_ORDER].toSorted()).toEqual(built.map((name) => path.basename(name, '.ts')).toSorted());
  });

  it('moves the hooks alone, one it does not know to the end, and keeps every byte of each file', () => {
    const app = { 'package/dist/app.mjs': 'app' };
    const rest = {
      'package/dist/hooks/deep/x.mjs': 'x',
      [long]: 'a long name',
      'package/package.json': '{}',
    };
    const files = {
      [hook('a-new-one')]: 'new',
      [hook('guard-bash')]: 'b'.repeat(600),
      [hook('pre-compact')]: 'p',
    };
    const ordered = {
      [hook('pre-compact')]: 'p',
      [hook('guard-bash')]: 'b'.repeat(600),
      [hook('a-new-one')]: 'new',
    };
    expect(
      hooksInOrder(tarOf({ ...app, ...files, ...rest })).equals(tarOf({ ...app, ...ordered, ...rest })),
    ).toBe(true);
  });

  it('changes nothing in an archive without hooks, and refuses what is no archive', () => {
    const tar = tarOf({ [long]: 'a long name', 'package/package.json': '{}' });
    expect(hooksInOrder(tar).equals(tar)).toBe(true);
    expect(() => hooksInOrder(SOURCE)).toThrow('npm packed no tar archive');
  });
});

describe('tightenTarball', () => {
  it('replaces the file and returns the facts of the new one', () => {
    const file = path.join(tempDir(), 'kit.tgz');
    writeFileSync(file, gzipSync(tarOf({ 'package/package.json': '{}' })));
    const facts = tightenTarball(file);
    const bytes = readFileSync(file);
    expect(facts).toEqual({
      size: bytes.length,
      integrity: `sha512-${createHash('sha512').update(bytes).digest('base64')}`,
      shasum: createHash('sha1').update(bytes).digest('hex'),
    });
  });
});

describe('pack-tight', () => {
  const folder = (): string => {
    const root = tempDir();
    writeFiles(root, {
      'package.json': '{ "name": "fixture-kit", "version": "1.2.0", "files": ["dist"] }',
      'dist/cli.mjs': 'export {};\n'.repeat(2_000),
    });
    return root;
  };

  it('prints the name of the one tarball, and any tar reads the package from it', () => {
    const destination = path.join(tempDir(), 'my packs');
    const env = { npm_config_cache: tempDir(), npm_config_update_notifier: 'false' };
    const result = runScript('scripts/pack-tight.mjs', { args: [destination], cwd: folder(), env });
    expect(result.stderr).toBe('');
    expect(result.stdout).toBe('fixture-kit-1.2.0.tgz\n');
    expect(readdirSync(destination)).toEqual(['fixture-kit-1.2.0.tgz']);
    const tarball = readFileSync(path.join(destination, 'fixture-kit-1.2.0.tgz'));
    expect(tarball.length).toBe(tightGzip(tarball).length);
    const listed = execFileSync('tar', ['-tzf', '-'], { input: tarball, encoding: 'utf8' });
    expect(listed.split(/\r?\n/).filter(Boolean).toSorted()).toEqual([
      'package/dist/cli.mjs',
      'package/package.json',
    ]);
  });

  it('asks for a destination', () => {
    const result = runScript('scripts/pack-tight.mjs', { cwd: folder() });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Usage: node scripts/pack-tight.mjs <destination>');
  });
});
