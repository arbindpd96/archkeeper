import { AGENTS, LOCKS } from 'package-manager-detector/constants';
import type { ProblemReport } from './errors.js';
import { parseJson } from './json.js';
import { openView } from './open-view.js';
import { DEPENDENCY_FIELDS, PACKAGE_JSON, packageManifest } from './project-manifests.js';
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
import { packageFiles } from './workspace-packages.js';

export { DEPENDENCY_FIELDS, PACKAGE_JSON } from './project-manifests.js';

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
/** Marks the test script that `npm init` writes, which only fails. */
const NPM_PLACEHOLDER = 'no test specified';
// A runner in watch mode never exits on its own. `react-scripts test` and `ng test` watch unless told not to.
const WATCHES = /\b(?:react-scripts|ng) test\b|--watch(?:All)?(?:=true)?(?![\w=-])/;
const WATCH_OFF = /--(?:no-watch|watch(?:All)?=false)(?![\w-])/;
const ENDING_TESTS = ['test:ci', 'test:run', 'test:once', 'test:unit'];
// Such a script watches as `test` does.
const STARTS_TEST = /\b(?:npm|pnpm|yarn|bun) (?:run )?test(?![\w:-])/;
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

/** The names of the package.json scripts that run something, without npm's placeholder. */
export function scriptNames(value: unknown): Set<string> {
  const scripts = recordOf(value) ?? {};
  return new Set(
    stringKeys(scripts).filter((name) => {
      const text = scripts[name];
      return typeof text === 'string' && !text.includes(NPM_PLACEHOLDER);
    }),
  );
}

/** The scripts that watch. Their text only marks them; it never reaches a template either. */
export function watchingScripts(value: unknown): Set<string> {
  const scripts = recordOf(value) ?? {};
  return new Set(
    stringKeys(scripts).filter((name) => {
      const text = scripts[name];
      return typeof text === 'string' && WATCHES.test(text) && !WATCH_OFF.test(text);
    }),
  );
}

/** The script that runs the tests and ends, beside a `test` that watches; undefined where `test` ends too. */
export function endingTest(value: unknown): string | undefined {
  const scripts = recordOf(value) ?? {};
  const watching = watchingScripts(scripts);
  if (!watching.has('test')) return undefined;
  const names = scriptNames(scripts);
  return ENDING_TESTS.find((name) => {
    if (!names.has(name) || watching.has(name)) return false;
    const text = String(scripts[name]);
    return !STARTS_TEST.test(text) || WATCH_OFF.test(text);
  });
}

// The packageManager field reads `pnpm@9.1.0+sha512...`; devEngines names the manager on its own.
function declaredManager(manifest: Readonly<Record<string, unknown>>): string | undefined {
  const field = manifest.packageManager;
  const engines = recordOf(recordOf(manifest.devEngines)?.packageManager);
  const named = typeof field === 'string' ? field.replace(/^\^/, '').split('@')[0] : engines?.name;
  return typeof named === 'string' && (AGENTS as readonly string[]).includes(named) ? named : undefined;
}

function packageFacts(text: string, warnings: ProblemReport[], file = PACKAGE_JSON): PackageFacts {
  const parsed = parseJson(text);
  const manifest = parsed.ok ? recordOf(parsed.value) : undefined;
  if (manifest === undefined) {
    const finding = parsed.ok
      ? { location: '', problem: 'is not a JSON object', hint: `fix ${file}` }
      : parsed.finding;
    warnings.push({ file, ...finding, problem: `${finding.problem}, so it was skipped` });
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

// The same order as `detect()` of package-manager-detector, which reads the disk itself.
function managerIn(names: readonly string[], declared: string | undefined): string | undefined {
  if (names.includes('rush.json')) return 'pnpm';
  if (declared !== undefined) return declared;
  const lock = Object.keys(LOCKS).find((file) => names.includes(file));
  return lock === undefined ? undefined : LOCKS[lock];
}

/** The package manager that a folder's package.json or lockfile names. */
export function declaredOrLocked(folder: ProjectView, names: readonly string[]): string | undefined {
  const text = names.includes(PACKAGE_JSON) ? folder.read(PACKAGE_JSON) : undefined;
  const manifest = text === undefined ? undefined : packageManifest(text);
  return managerIn(names, manifest === undefined ? undefined : declaredManager(manifest));
}

// A workspace package with no lockfile of its own uses the manager of the workspace root.
function packageManager(view: ProjectView, names: readonly string[], facts: PackageFacts): string {
  const own = managerIn(names, facts.manager);
  if (own !== undefined) return own;
  for (const folder of view.above?.() ?? []) {
    const found = declaredOrLocked(folder, folder.list(''));
    if (found !== undefined) return found;
  }
  return 'npm';
}

// The managers that do not run a script as `<name> run`.
// A test holds this against package-manager-detector's own table, which is too large to ship for one of its commands.
const OTHER_RUNS: Readonly<Record<string, string>> = { 'pnpm-rush': 'rush-pnpm run', deno: 'deno task' };

/** The command that runs a package.json script through a package manager, such as `pnpm run test`. */
export function runCommand(manager: string, script: string): string {
  return `${OTHER_RUNS[manager] ?? `${manager.replace(/@.*$/, '')} run`} ${script}`;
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

// A framework that only a package of the workspace uses counts. Its tools do not: what runs them looks in the root.
function packagesBelow(view: ProjectView, names: readonly string[], warnings: ProblemReport[]): string[] {
  const open = openView(view, warnings);
  return packageFiles(open, names).flatMap((file) => {
    const text = open.read(file);
    return text === undefined ? [] : [...packageFacts(text, warnings, file).packages];
  });
}

function language(names: readonly string[], packages: ReadonlySet<string>): Language {
  return names.includes('tsconfig.json') || packages.has('typescript') ? 'typescript' : 'javascript';
}

/** What a project root says about its JavaScript or TypeScript, or undefined when it has no package.json. */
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
  const all = new Set([...facts.packages, ...packagesBelow(view, names, warnings)]);
  return {
    languages: [language(names, facts.packages)],
    packageManager: manager,
    pnp: names.some((name) => PNP_LOADERS.includes(name)),
    tools: tools.map(([tool]) => tool),
    frameworks: NODE_FRAMEWORKS.filter((framework) => all.has(framework)),
    monorepo: facts.workspaces || WORKSPACE_FILES.some((file) => names.includes(file)),
    commands: scriptCommands(facts, manager),
    warnings,
  };
}
