import type { Agent } from 'package-manager-detector';
import { resolveCommand } from 'package-manager-detector/commands';
import { AGENTS, LOCKS } from 'package-manager-detector/constants';
import type { ProblemReport } from './errors.js';
import { parseJson } from './json.js';
import {
  type CommandPurpose,
  type DetectedCommand,
  type Framework,
  type Language,
  PURPOSES,
  type ProjectView,
  recordOf,
  type StackSignals,
  type Tool,
} from './stack-profile.js';

/** The manifest of an npm package. */
export const PACKAGE_JSON = 'package.json';

/** A tool's package and the config file names that also give it away. */
const TOOLS: readonly (readonly [tool: Tool, pkg: string, config: RegExp])[] = [
  ['prettier', 'prettier', /^(?:\.prettierrc(?:\.\w+)?|prettier\.config\.[cm]?[jt]s)$/],
  ['eslint', 'eslint', /^(?:eslint\.config\.[cm]?[jt]s|\.eslintrc(?:\.\w+)?)$/],
  ['biome', '@biomejs/biome', /^biome\.jsonc?$/],
  ['tsc', 'typescript', /^tsconfig\.json$/],
  ['vitest', 'vitest', /^vitest\.(?:config|workspace)\.[cm]?[jt]s$/],
  ['jest', 'jest', /^jest\.config\.(?:[cm]?[jt]s|json)$/],
];
const NODE_FRAMEWORKS: readonly Framework[] = ['react', 'next'];
/** What the test script `npm init` writes prints: it only fails, so listing it would name a command that never works. */
export const NPM_PLACEHOLDER = 'no test specified';
// A runner in watch mode never exits on its own: `--watch` or `--watchAll`, and react-scripts test and ng test, which
// watch unless the script turns it off.
const WATCHES = /\b(?:react-scripts|ng) test\b|--watch(?:All)?(?:=true)?(?![\w=-])/;
const WATCH_OFF = /--(?:no-watch|watch(?:All)?=false)(?![\w-])/;
/** The files that make a root a workspace, besides the `workspaces` of its package.json. */
export const WORKSPACE_FILES = ['pnpm-workspace.yaml', 'lerna.json', 'nx.json', 'turbo.json', 'rush.json'];
const PNP_LOADERS = ['.pnp.cjs', '.pnp.js'];
/** The package.json script names detection looks for, by what each does. */
export const SCRIPT_NAMES: Readonly<Record<CommandPurpose, readonly string[]>> = {
  build: ['build'],
  test: ['test'],
  lint: ['lint'],
  format: ['format', 'fmt'],
  typecheck: ['typecheck', 'type-check', 'types'],
};
/** The package.json fields that name other packages. */
export const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];

/** What the kit reads from package.json, each field read on its own so one odd field drops only itself. */
interface PackageFacts {
  readonly packages: ReadonlySet<string>;
  readonly scripts: ReadonlySet<string>;
  /** The scripts that start a watcher, which never exits on its own. */
  readonly watching: ReadonlySet<string>;
  readonly manager: string | undefined;
  readonly workspaces: boolean;
}

const NO_FACTS: PackageFacts = {
  packages: new Set(),
  scripts: new Set(),
  watching: new Set(),
  manager: undefined,
  workspaces: false,
};

function stringKeys(value: unknown): string[] {
  const record = recordOf(value);
  return record === undefined ? [] : Object.keys(record).filter((key) => typeof record[key] === 'string');
}

/** The names of package.json `scripts` that run something: npm's placeholder and values that are not text are left out. */
export function scriptNames(value: unknown): Set<string> {
  const scripts = recordOf(value) ?? {};
  return new Set(
    stringKeys(scripts).filter((name) => {
      const text = scripts[name];
      return typeof text === 'string' && !text.includes(NPM_PLACEHOLDER);
    }),
  );
}

// The script's text only marks a script that watches; it never reaches a template either.
function watchingScripts(value: unknown): Set<string> {
  const scripts = recordOf(value) ?? {};
  return new Set(
    stringKeys(scripts).filter((name) => {
      const text = scripts[name];
      return typeof text === 'string' && WATCHES.test(text) && !WATCH_OFF.test(text);
    }),
  );
}

// The packageManager field reads `pnpm@9.1.0+sha512...`; devEngines names the manager on its own.
function declaredManager(manifest: Readonly<Record<string, unknown>>): string | undefined {
  const field = manifest.packageManager;
  const engines = recordOf(recordOf(manifest.devEngines)?.packageManager);
  const named = typeof field === 'string' ? field.replace(/^\^/, '').split('@')[0] : engines?.name;
  return typeof named === 'string' && (AGENTS as readonly string[]).includes(named) ? named : undefined;
}

function packageFacts(text: string, warnings: ProblemReport[]): PackageFacts {
  const parsed = parseJson(text);
  const manifest = parsed.ok ? recordOf(parsed.value) : undefined;
  if (manifest === undefined) {
    const finding = parsed.ok
      ? { location: '', problem: 'is not a JSON object', hint: 'fix package.json' }
      : parsed.finding;
    warnings.push({ file: PACKAGE_JSON, ...finding, problem: `${finding.problem}, so it was skipped` });
    return NO_FACTS;
  }
  return {
    packages: new Set(DEPENDENCY_FIELDS.flatMap((field) => stringKeys(manifest[field]))),
    scripts: scriptNames(manifest.scripts),
    watching: watchingScripts(manifest.scripts),
    manager: declaredManager(manifest),
    workspaces: manifest.workspaces !== undefined,
  };
}

// One folder as package-manager-detector's detect() reads it: rush.json means pnpm, then the manager package.json
// names, then the first lockfile's.
function managerIn(names: readonly string[], declared: string | undefined): string | undefined {
  if (names.includes('rush.json')) return 'pnpm';
  if (declared !== undefined) return declared;
  const lock = Object.keys(LOCKS).find((file) => names.includes(file));
  return lock === undefined ? undefined : LOCKS[lock];
}

function declaredAbove(folder: ProjectView, names: readonly string[]): string | undefined {
  const text = names.includes(PACKAGE_JSON) ? folder.read(PACKAGE_JSON) : undefined;
  const parsed = text === undefined ? undefined : parseJson(text);
  const manifest = parsed?.ok === true ? recordOf(parsed.value) : undefined;
  return manifest === undefined ? undefined : declaredManager(manifest);
}

// As detect() walks up: a workspace package with no lockfile of its own uses the workspace root's manager.
function packageManager(view: ProjectView, names: readonly string[], facts: PackageFacts): string {
  const own = managerIn(names, facts.manager);
  if (own !== undefined) return own;
  for (const folder of view.above?.() ?? []) {
    const folderNames = folder.list('');
    const found = managerIn(folderNames, declaredAbove(folder, folderNames));
    if (found !== undefined) return found;
  }
  return 'npm';
}

/** The command that runs a package.json script through a package manager, such as `pnpm run test`. */
export function runCommand(manager: string, script: string): string {
  const resolved = resolveCommand(manager as Agent, 'run', [script]);
  return resolved === null ? `${manager} run ${script}` : [resolved.command, ...resolved.args].join(' ');
}

// Commands come from fixed script names, never from a script's text, so no project data reaches a template.
function scriptCommands(facts: PackageFacts, manager: string): DetectedCommand[] {
  return PURPOSES.flatMap((purpose) => {
    const script = SCRIPT_NAMES[purpose].find((name) => facts.scripts.has(name));
    if (script === undefined) return [];
    const command: DetectedCommand = { stack: 'ts', purpose, command: runCommand(manager, script) };
    return [facts.watching.has(script) ? { ...command, watches: true } : command];
  });
}

function language(names: readonly string[], packages: ReadonlySet<string>): Language {
  return names.includes('tsconfig.json') || packages.has('typescript') ? 'typescript' : 'javascript';
}

/**
 * The JS/TS package manager, whether Yarn Plug'n'Play installs the packages, and the signals of a project root, or
 * undefined when it has no package.json (#25).
 */
export function nodeSignals(
  view: ProjectView,
  names: readonly string[],
): (StackSignals & { readonly packageManager: string; readonly pnp: boolean }) | undefined {
  const text = names.includes(PACKAGE_JSON) ? view.read(PACKAGE_JSON) : undefined;
  if (text === undefined) return undefined;
  const warnings: ProblemReport[] = [];
  const facts = packageFacts(text, warnings);
  const manager = packageManager(view, names, facts);
  const tools = TOOLS.filter(
    ([, pkg, config]) => facts.packages.has(pkg) || names.some((name) => config.test(name)),
  );
  return {
    languages: [language(names, facts.packages)],
    packageManager: manager,
    pnp: names.some((name) => PNP_LOADERS.includes(name)),
    tools: tools.map(([tool]) => tool),
    frameworks: NODE_FRAMEWORKS.filter((framework) => facts.packages.has(framework)),
    monorepo: facts.workspaces || WORKSPACE_FILES.some((file) => names.includes(file)),
    commands: scriptCommands(facts, manager),
    warnings,
  };
}
