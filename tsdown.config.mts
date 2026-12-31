import { existsSync, readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, type Rolldown, type UserConfig } from 'tsdown';
import { noSchemaDescriptions, onlyMarkedLexer } from './scripts/trim-bundle.mjs';

const ROOT = import.meta.dirname;
const HOOK_SOURCES = path.join(ROOT, 'src/hooks');
const NODE_MODULES = /(?:^|\/)node_modules\//;

/**
 * Writes `<bundle>.inlined.json` beside each bundle, listing the `node_modules` files in its build's module
 * graph, relative to `root` and sorted. scripts/third-party-licenses.mjs reads these lists, so the license file
 * comes from the bundler rather than from comments in the output (#71). package.json `files` leaves them out.
 */
export function inlinedModules(root: string): Rolldown.Plugin {
  // Module ids may be real paths (macOS /var is a symlink) or keep the root as given (a Windows 8.3 short
  // name), so each id is made relative to whichever form contains it.
  const roots = [...new Set([realpathSync.native(root), path.resolve(root)])];
  const relative = (id: string): string => {
    const inside = roots.map((base) => path.relative(base, id)).find((file) => !file.startsWith('..'));
    return (inside ?? path.relative(roots[0] ?? root, id)).replaceAll('\\', '/');
  };
  return {
    name: 'inlined-modules',
    generateBundle(_options, bundle) {
      // The whole graph, not chunk.moduleIds: a module whose constants were folded into another module drops
      // out of moduleIds, yet its code still ships. Listing a package that tree-shaking emptied costs nothing.
      const files = [...this.getModuleIds()]
        .filter((id) => !id.startsWith('\0'))
        .map(relative)
        .filter((file) => NODE_MODULES.test(file));
      const source = `${JSON.stringify([...new Set(files)].sort(), null, 2)}\n`;
      const chunks = Object.values(bundle).filter((output) => output.type === 'chunk');
      for (const chunk of chunks) {
        this.emitFile({ type: 'asset', fileName: chunk.fileName.replace(/\.mjs$/, '.inlined.json'), source });
      }
    },
  };
}

// The target comes from engines.node, and onlyImport fails a bundle that imports anything but node: built-ins. Bundles
// drop JSDoc, whose licenses THIRD_PARTY_LICENSES.md holds, and the `//#region` line of each source file, for their
// size. Hooks stay unminified: users commit them, and a stack trace points at readable code (ADR-0017).
const shared = {
  platform: 'node',
  format: 'esm',
  dts: false,
  sourcemap: false,
  alias: { 'jsonc-parser': 'jsonc-parser/lib/esm/main.js' },
  inputOptions: { experimental: { attachDebugInfo: 'none' } },
  outputOptions: { codeSplitting: false, comments: { legal: true, annotation: true, jsdoc: false } },
  plugins: [inlinedModules(ROOT)],
} satisfies UserConfig;

function hookFiles(): string[] {
  if (!existsSync(HOOK_SOURCES)) return [];
  return readdirSync(HOOK_SOURCES, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts'))
    .map((entry) => entry.name)
    .sort();
}

const RULE_EVERY_HOOK_BREAKS = '/* eslint max-lines: [2, 1] */';
const LINT_OFF = `${RULE_EVERY_HOOK_BREAKS}\n/* eslint-disable */`;

/** One build per hook keeps every hook bundle self-contained; vitest's global setup runs them before the tests. */
export const hookBuilds: UserConfig[] = hookFiles().map((file): UserConfig => ({
  ...shared,
  entry: { [`hooks/${path.basename(file, '.ts')}`]: `src/hooks/${file}` },
  deps: { onlyBundle: [], onlyImport: [] },
  banner: LINT_OFF,
}));

// Class names survive minifying because commander takes an error's `name` from its class.
const KEEP_CLASS_NAMES = { class: true, function: false };

// A package missing here fails the build, so none, such as a YAML parser, enters the bundle unnoticed.
const CLI_PACKAGES = [
  '@clack/core',
  '@clack/prompts',
  'commander',
  'fast-string-truncated-width',
  'fast-string-width',
  'fast-wrap-ansi',
  'jsonc-parser',
  'marked',
  'node-diff3',
  'package-manager-detector',
  'sisteransi',
  'smol-toml',
  'zod',
];

// Node.js links static imports before code runs, so the program is a chunk behind the bin's version check. Hidden maps
// change no bundle; a GitHub Release carries app.mjs.map, and package.json `files` keeps maps out (ADR-0017).
const cliBuild = {
  ...shared,
  sourcemap: 'hidden',
  minify: { compress: { keepNames: KEEP_CLASS_NAMES }, mangle: { keepNames: KEEP_CLASS_NAMES } },
  plugins: [...shared.plugins, onlyMarkedLexer(), noSchemaDescriptions()],
  entry: { cli: 'src/cli/bin.ts' },
  deps: { onlyBundle: CLI_PACKAGES, onlyImport: [] },
  outputOptions: {
    ...shared.outputOptions,
    codeSplitting: true,
    comments: { legal: true, annotation: false, jsdoc: false },
    // npm packs by base name: `main.mjs` would part the hooks, whose shared code gzip only finds within 32 kB.
    chunkFileNames: ({ name }) => `${name === 'main' ? 'app' : name}.mjs`,
  },
} satisfies UserConfig;

export default defineConfig([cliBuild, ...hookBuilds]);
