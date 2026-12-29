import { parse } from 'smol-toml';
import { DEPENDENCY_FIELDS, PACKAGE_JSON } from './detect-node.js';
import { parseJson } from './json.js';
import { recordOf } from './stack-profile.js';

/**
 * What a project file says about linting: it configures this linter, it sets up another one, or it cannot be read,
 * so it may do either.
 */
export type LintSetup = 'own' | 'other' | 'unread';

/** A linter the kit has a config for, and everything that shows a project has set up linting already. */
export interface Linter {
  readonly name: string;
  /** The file the kit creates at the project's root. */
  readonly target: string;
  /** Every file name the linter reads its config from. */
  readonly configs: readonly string[];
  /** The config files of other linters for the same language. */
  readonly otherConfigs: readonly string[];
  /** The files that can hold a config next to other things. */
  readonly shared: readonly string[];
  /** More such files at the project's root and below, by the form of `<folder>/<name>`. */
  readonly sharedNames?: RegExp;
  readonly setupIn: (file: string, text: string) => LintSetup | undefined;
  /** How a user takes the kit's settings over into `file`, which configures the linter. */
  readonly takeOver: (file: string) => string;
}

const PYPROJECT = 'pyproject.toml';
const OTHER_JS_LINTERS = ['@biomejs/biome', 'oxlint', 'semistandard', 'standard', 'ts-standard', 'xo'];
const CONFIG_FLAG = /\beslint\b[^&|;]*\s(?:-c|--config)\b/;
const COPY = 'copy the lines you want into it';

/** The packages a package.json lists in any of its dependency fields. */
export function packageNames(manifest: Readonly<Record<string, unknown>>): string[] {
  return DEPENDENCY_FIELDS.flatMap((field) => Object.keys(recordOf(manifest[field]) ?? {}));
}

/** The object in a package.json text, or undefined when it holds none. */
export function packageManifest(text: string): Readonly<Record<string, unknown>> | undefined {
  const parsed = parseJson(text);
  return parsed.ok ? recordOf(parsed.value) : undefined;
}

function packageSetup(_file: string, text: string): LintSetup | undefined {
  const manifest = packageManifest(text);
  if (manifest === undefined) return 'unread';
  const scripts = Object.values(recordOf(manifest.scripts) ?? {});
  const named = scripts.some((script) => typeof script === 'string' && CONFIG_FLAG.test(script));
  if (manifest.eslintConfig !== undefined || named) return 'own';
  const known = [...Object.keys(manifest), ...packageNames(manifest)];
  return OTHER_JS_LINTERS.some((linter) => known.includes(linter)) ? 'other' : undefined;
}

function isToml(text: string): boolean {
  try {
    parse(text);
    return true;
  } catch {
    return false;
  }
}

// A name anywhere counts, as a section, a dependency, a tox command or a pre-commit hook: a project that runs a linter
// without a config would get new findings from one.
function pythonSetup(file: string, text: string): LintSetup | undefined {
  if (file === PYPROJECT && !isToml(text)) return 'unread';
  if (/\bruff\b/i.test(text)) return 'own';
  return /\b(?:flake8|pylint)\b/i.test(text) ? 'other' : undefined;
}

function ruffTakeOver(file: string): string {
  if (file.endsWith(PYPROJECT)) return `${COPY}, with [lint] as [tool.ruff.lint]`;
  return file.endsWith('ruff.toml') ? COPY : 'copy the lines you want into a ruff.toml';
}

/** The linters whose configs the language packs ship, each with the names its documentation lists. */
export const LINTERS: readonly Linter[] = [
  {
    name: 'ESLint',
    target: 'eslint.config.mjs',
    configs: [
      ...['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'].map((extension) => `eslint.config.${extension}`),
      ...['', '.js', '.cjs', '.yaml', '.yml', '.json'].map((extension) => `.eslintrc${extension}`),
    ],
    otherConfigs: [
      ...['biome.json', 'biome.jsonc', '.biome.json', '.biome.jsonc', 'deno.json', 'deno.jsonc'],
      ...['.oxlintrc.json', '.oxlintrc.jsonc', 'oxlint.config.ts', 'oxlint.config.mts', 'tslint.json'],
    ],
    shared: [PACKAGE_JSON],
    setupIn: packageSetup,
    takeOver: (file) =>
      /eslint\.config\.\w+$/.test(file)
        ? COPY
        : 'copy the lines you want into an eslint.config file (an older setup moves there first)',
  },
  {
    name: 'Ruff',
    target: 'ruff.toml',
    configs: ['ruff.toml', '.ruff.toml'],
    otherConfigs: ['.flake8', '.pylintrc', '.pylintrc.toml', 'pylintrc', 'pylintrc.toml'],
    shared: [PYPROJECT, 'setup.cfg', 'tox.ini', '.pre-commit-config.yaml', 'Pipfile'],
    sharedNames: /requirements(?:[\w.-]*|[\\/][\w.-]+)\.txt$|[\\/]pylock[\w.-]*\.toml$/i,
    setupIn: pythonSetup,
    takeOver: ruffTakeOver,
  },
];

/** The ESLint config without its TypeScript lines, for a project that has only JavaScript. */
export function javaScriptOnly(config: string): string {
  return config
    .split('\n')
    .filter((line) => !/tseslint|tsFiles/.test(line))
    .join('\n');
}
