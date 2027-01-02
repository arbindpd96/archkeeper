import { declaredOrLocked, runCommand, scriptNames, watchingScripts } from './detect-node.js';
import type { NamedCommand } from './command-table.js';
import { openView } from './open-view.js';
import { PACKAGE_JSON, packageManifest } from './project-manifests.js';
import { type ProjectView, recordOf, type StackProfile } from './stack-profile.js';
import { MAX_PACKAGES, packageFiles } from './workspace-packages.js';

// Each runs a script in the folder of one package and leaves the shell where it is. Bun's page shows no such form.
const IN_FOLDER: Readonly<Record<string, string>> = {
  npm: 'npm --prefix',
  pnpm: 'pnpm -C',
  yarn: 'yarn --cwd',
};

// A folder's name can hold a sentence, and Claude reads the line. One that begins with a hyphen reads as an option.
const PLAIN = /^(?!-)(?!.*\/-)[\w./-]{1,100}$/;

/** How to test one package of a workspace, with a placeholder for its folder, and which packages have tests. */
export interface PackageTest {
  readonly command: string;
  /** The folder of the first package that has tests. */
  readonly example: string;
  readonly tested: number;
  readonly all: number;
  /** Whether there may be more packages than were read. */
  readonly isCut: boolean;
}

// Such as `echo "No tests"` or `exit 0`, which passes and tests nothing.
const TESTS_NOTHING = /^(?:echo\b[^&|;]*(?:&& ?)?)?(?:true|exit 0)?$/;
// These build the packages that a package needs before they test it, which its own script does not.
const BUILDS_FIRST = /(?:^|[\s;&|/])(?:turbo|nx|lage|moon)(?:\s|$)/;

const scriptsIn = (text = ''): Readonly<Record<string, unknown>> =>
  recordOf(packageManifest(text)?.scripts) ?? {};

function hasTest(text?: string): boolean {
  const scripts = scriptsIn(text);
  const isReal = scriptNames(scripts).has('test') && !watchingScripts(scripts).has('test');
  return isReal && !TESTS_NOTHING.test(String(scripts.test).trim());
}

// Looks at the root's `test` script, and at the scripts it names.
function buildsFirst(text?: string): boolean {
  const scripts = scriptsIn(text);
  const words = new Set(String(scripts.test).split(/[\s;&|]+/));
  const called = Object.keys(scripts).filter((name) => name === 'test' || words.has(name));
  return called.some((name) => BUILDS_FIRST.test(String(scripts[name])));
}

/** Whether AGENTS.md names the tests of the project's JavaScript. Where it names none, JavaScript must stand alone. */
export function testsJavaScript(profile: StackProfile, commands: readonly NamedCommand[]): boolean {
  const tests = commands.filter(({ purpose }) => purpose === 'test');
  if (tests.length === 0) {
    return profile.languages.every((language) => language === 'typescript' || language === 'javascript');
  }
  const own = runCommand(profile.packageManager ?? 'npm', 'test');
  return tests.some(({ command }) => command === own);
}

/**
 * How to test one package of a JavaScript workspace. Undefined where fewer than two have a `test` script, the manager
 * is not known, or the root's tests build packages first. Nothing here lets a command run unasked (ADR-0023).
 */
export function packageTest(view: ProjectView): PackageTest | undefined {
  const open = openView(view);
  const names = open.list('');
  const program = IN_FOLDER[declaredOrLocked(open, names) ?? ''];
  if (program === undefined || buildsFirst(open.read(PACKAGE_JSON))) return undefined;
  const files = packageFiles(open, names);
  const plain = files.filter((file) => PLAIN.test(file));
  const tested = plain.filter((file) => hasTest(open.read(file)));
  const [first] = tested;
  if (first === undefined || tested.length < 2) return undefined;
  return {
    command: `${program} <folder> run test`,
    example: first.slice(0, first.lastIndexOf('/')),
    tested: tested.length,
    all: plain.length,
    isCut: files.length === MAX_PACKAGES,
  };
}
