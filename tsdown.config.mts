import { existsSync, readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { oneLazyModule } from './scripts/one-lazy-module.mjs';
import { defineConfig, type Rolldown, type UserConfig } from 'tsdown';
import {
  eachLicenseCommentOnce,
  noBudgetComments,
  noDemoFields,
  noSchemaDescriptions,
  onlyMarkedLexer,
  onlyReachedCommander,
} from './scripts/trim-bundle.mjs';
import { onlyAskedPrompts } from './scripts/trim-prompts.mjs';

const ROOT = import.meta.dirname;
const HOOK_SOURCES = path.join(ROOT, 'src/hooks');
const NODE_MODULES = /(?:^|\/)node_modules\//;

/**
 * Writes `<bundle>.inlined.json` beside each bundle, with the `node_modules` files it inlines, relative to `root`.
 * The license file is made from these lists; the package leaves them out.
 */
export function inlinedModules(root: string): Rolldown.Plugin {
  // A module id may be a real path, as macOS links /var elsewhere. It may also keep the root as given, such as a
  // Windows 8.3 short name.
  const roots = [...new Set([realpathSync.native(root), path.resolve(root)])];
  const relative = (id: string): string => {
    const inside = roots.map((base) => path.relative(base, id)).find((file) => !file.startsWith('..'));
    return (inside ?? path.relative(roots[0] ?? root, id)).replaceAll('\\', '/');
  };
  return {
    name: 'inlined-modules',
    generateBundle(_options, bundle) {
      // `chunk.moduleIds` leaves out a module whose constants were folded into another, yet its code still ships.
      // The whole graph may name a package of which nothing is left, which does no harm.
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

// For their size, bundles drop JSDoc, `//#region` lines and `@__PURE__`, a hint for a bundler that would read them again.
// THIRD_PARTY_LICENSES.md holds the licenses.
// Hooks stay unminified, since users commit and review them (ADR-0017).
const shared = {
  platform: 'node',
  format: 'esm',
  dts: false,
  sourcemap: false,
  alias: { 'jsonc-parser': 'jsonc-parser/lib/esm/main.js' },
  inputOptions: { experimental: { attachDebugInfo: 'none' } },
  outputOptions: { codeSplitting: false, comments: { legal: true, annotation: false, jsdoc: false } },
  plugins: [inlinedModules(ROOT), oneLazyModule('guard-bash', 'session-start')],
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

// Node.js links static imports before any code runs, so the program is a chunk behind the bin's version check.
// The source maps are hidden: a GitHub Release carries one, the package none (ADR-0017).
const cliBuild = {
  ...shared,
  sourcemap: 'hidden',
  minify: { compress: { keepNames: KEEP_CLASS_NAMES }, mangle: { keepNames: KEEP_CLASS_NAMES } },
  plugins: [
    ...shared.plugins,
    onlyMarkedLexer(),
    onlyReachedCommander(),
    onlyAskedPrompts(),
    noSchemaDescriptions(),
    noDemoFields(),
    noBudgetComments(),
    eachLicenseCommentOnce(),
  ],
  entry: { cli: 'src/cli/bin.ts' },
  deps: { onlyBundle: CLI_PACKAGES, onlyImport: [] },
  outputOptions: {
    ...shared.outputOptions,
    codeSplitting: true,
    // The package's file list and the source map of each release name the program `app.mjs` (ADR-0017).
    chunkFileNames: ({ name }) => `${name === 'main' ? 'app' : name}.mjs`,
  },
} satisfies UserConfig;

export default defineConfig([cliBuild, ...hookBuilds]);
