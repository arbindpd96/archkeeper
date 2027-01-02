import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateRawSync, gunzipSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { assertSameFiles, ORDER, placedTar, tightenTarball, tightGzip } from '../scripts/tight-tarball.mjs';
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

/** One file of a tar archive as npm writes it: a header block, then the content in whole blocks. */
function tarFile(name: string, text: string, type = '0'): Buffer {
  const header = Buffer.alloc(512);
  header.write(`package/${name}`);
  header.write(`${Buffer.byteLength(text).toString(8).padStart(11, '0')}\0`, 124);
  header.write(type, 156);
  header.write('ustar\0', 257);
  const content = Buffer.alloc(Math.ceil(Buffer.byteLength(text) / 512) * 512);
  content.write(text);
  return Buffer.concat([header, content]);
}

const tarOf = (...files: readonly Buffer[]): Buffer => Buffer.concat([...files, Buffer.alloc(1024)]);

describe('placedTar', () => {
  const [a, b, c, d] = [
    tarFile('a', 'a'),
    tarFile('b', 'b'.repeat(600)),
    tarFile('c', ''),
    tarFile('d', 'd'),
  ];

  it('puts each file at its line and the others at the star, as npm had them, byte for byte', () => {
    expect(placedTar(tarOf(a, b, c, d), ['c', '*', 'gone', 'a']).equals(tarOf(c, b, d, a))).toBe(true);
  });

  it.each<[string, Buffer]>([
    ['a file that is no tar archive', SOURCE],
    ['a header that describes another file', tarOf(tarFile('long', 'path=x\n', 'x'), a)],
    ['a link', tarOf(a, tarFile('link', '', '2'))],
    ['an archive that is cut short', b.subarray(0, 1024)],
    ['a size it cannot read', tarOf(Buffer.from(a).fill('z', 124, 136), b)],
  ])('refuses %s', (_name, tar) => {
    expect(() => placedTar(tar)).toThrow('something else than a tar archive of plain files');
  });

  it.each<[string, Buffer]>([
    ['lost', tarOf(b)],
    ['there twice', tarOf(a, b, b)],
    ['changed', tarOf(a, tarFile('b', 'B'.repeat(600)))],
    ['under another name', tarOf(a, tarFile('B', 'b'.repeat(600)))],
  ])('has a proof that fails when a file is %s', (_name, after) => {
    expect(() => {
      assertSameFiles(tarOf(a, b), tarOf(b, a));
    }).not.toThrow();
    expect(() => {
      assertSameFiles(tarOf(a, b), after);
    }).toThrow('changed what the package holds');
  });

  it('has a line for every hook, schema and license file of the package', () => {
    const files = readFileSync(path.join(REPO_ROOT, 'scripts/package-files.txt'), 'utf8').split('\n');
    const sharing = files.filter(
      (file) => file.startsWith('dist/hooks/') || file.startsWith('schema/') || file.includes('LICENSE'),
    );
    expect(ORDER.filter((line) => line !== '*').toSorted()).toEqual(sharing.toSorted());
    const hooks = readdirSync(path.join(REPO_ROOT, 'src/hooks')).filter((name) => name.endsWith('.ts'));
    expect(ORDER).toEqual(
      expect.arrayContaining(hooks.map((name) => `dist/hooks/${path.basename(name, '.ts')}.mjs`)),
    );
  });
});

describe('tightenTarball', () => {
  it('replaces the file and returns the facts of the new one', () => {
    const file = path.join(tempDir(), 'kit.tgz');
    const [hook, license] = [tarFile('dist/hooks/guard-bash.mjs', 'x'), tarFile('LICENSE', 'y')];
    writeFileSync(file, gzipSync(tarOf(hook, license)));
    const facts = tightenTarball(file);
    const bytes = readFileSync(file);
    expect(gunzipSync(bytes).equals(tarOf(license, hook))).toBe(true);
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
