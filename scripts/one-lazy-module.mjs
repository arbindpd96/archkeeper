import path from 'node:path';
import { Rolldown } from 'tsdown';

const PACKAGE = /[\\/]node_modules[\\/]/;
const SHARED = 'loaded-at-once:';

const secondImport = (importer, id) => `a hook has one import(), in its entry, but ${importer} imports ${id}`;

/** Bundles one file in memory as a hook is: nothing minified, no JSDoc, no split. */
async function bundle(input, plugin) {
  const build = await Rolldown.rolldown({
    input,
    platform: 'node',
    plugins: [plugin],
    experimental: { attachDebugInfo: 'none' },
  });
  try {
    const { output } = await build.generate({
      format: 'esm',
      codeSplitting: false,
      comments: { legal: true, annotation: false, jsdoc: false },
    });
    return output[0].code;
  } finally {
    await build.close();
  }
}

/** Lists the files an entry loads at once: those it reaches without a dynamic import. */
async function loadedAtOnce(entry) {
  const files = new Set();
  await bundle(entry, {
    name: 'loaded-at-once',
    resolveId: (id, _importer, { kind }) => (kind === 'dynamic-import' ? { id, external: true } : null),
    load(id) {
      files.add(id);
      return null;
    },
  });
  return files;
}

/** Keeps the files that the entry loads at once out of the lazy module, and refuses every package. */
function lazyImports(entry, shared) {
  return {
    name: 'lazy-imports',
    async resolveId(id, importer, options) {
      if (importer === undefined) return null;
      if (options.kind === 'dynamic-import') return this.error(secondImport(importer, id));
      if (id.startsWith('node:')) return { id, external: true, moduleSideEffects: false };
      const found = await this.resolve(id, importer, { ...options, skipSelf: true });
      if (!found || found.external || PACKAGE.test(found.id)) {
        return this.error(`a hook bundles and imports no package, but ${importer} imports ${id}`);
      }
      if (!shared.has(found.id)) return found;
      const relative = path.relative(path.dirname(entry), found.id).replaceAll('\\', '/');
      return { id: SHARED + relative, external: true };
    },
  };
}

/**
 * Hands what an entry of these names imports dynamically to the build as one module, which a build of its own makes.
 * Otherwise the bundler wraps every file behind that import, which takes thousands of bytes in a hook of many files.
 * The one module still loads inside the import.
 */
export function oneLazyModule(...names) {
  const entries = new Map();
  return {
    name: 'one-lazy-module',
    async resolveId(id, importer, options) {
      if (id.startsWith(SHARED)) {
        return path.resolve(path.dirname(entries.get(importer)), id.slice(SHARED.length));
      }
      if (options.kind !== 'dynamic-import') return null;
      const entry = [...this.getModuleIds()].find((file) => this.getModuleInfo(file)?.isEntry);
      if (entry === undefined || !names.includes(path.parse(entry).name)) return null;
      const found = await this.resolve(id, importer, { ...options, skipSelf: true });
      if (!found || found.external) return found;
      // A second lazy module would hold its own copy of what both import.
      if (importer !== entry || [...entries].some(([file, by]) => by === entry && file !== found.id)) {
        return this.error(secondImport(importer, id));
      }
      entries.set(found.id, entry);
      return found;
    },
    async load(id) {
      const entry = entries.get(id);
      if (entry === undefined) return null;
      return { code: await bundle(id, lazyImports(entry, await loadedAtOnce(entry))), moduleType: 'js' };
    },
  };
}
