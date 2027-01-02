import type { ProblemReport } from './errors.js';
import { isRecord } from './json.js';
import { type Stack, stackNames } from './schema-parts.js';

/** How detection reads a project, passed in so that the core touches no disk. */
export interface ProjectView {
  /** The names in a project folder, `''` for the root; empty when the folder is absent. */
  readonly list: (folder: string) => readonly string[];
  /** The text of a project file, or undefined when it is absent or not a regular UTF-8 text file. */
  readonly read: (file: string) => string | undefined;
  /**
   * The folders above the project, nearest first, up to the root of its git repository.
   * Only the package manager is looked up there.
   */
  readonly above?: () => readonly ProjectView[];
}

/** Languages detection reports, in this order (ADR-0006). */
export const LANGUAGES = [
  'typescript',
  'javascript',
  'python',
  'rust',
  'go',
  'dotnet',
  'java',
  'zig',
  'ruby',
  'php',
] as const;

/** A language from {@link LANGUAGES}. */
export type Language = (typeof LANGUAGES)[number];

/** Each language's name as init's report and the architecture map print it. */
export const LANGUAGE_NAMES: Readonly<Record<Language, string>> = {
  typescript: 'TypeScript',
  javascript: 'JavaScript',
  python: 'Python',
  rust: 'Rust',
  go: 'Go',
  dotnet: '.NET',
  java: 'Java',
  zig: 'Zig',
  ruby: 'Ruby',
  php: 'PHP',
};

/** What a screen says it found in a project with none of {@link LANGUAGES}. */
export const NO_LANGUAGE = 'no TypeScript, JavaScript or Python yet';

/** The tools detection knows, by the job each does, in report order; biome and ruff do two jobs. */
export const TOOL_JOBS = {
  formatters: ['prettier', 'biome', 'ruff', 'black'],
  linters: ['eslint', 'biome', 'ruff'],
  typeCheckers: ['tsc', 'mypy', 'pyright'],
  testRunners: ['vitest', 'jest', 'pytest'],
} as const;

/** The detected tools by job, each list in {@link TOOL_JOBS} order. */
export type ToolsByJob = { readonly [Job in keyof typeof TOOL_JOBS]: readonly string[] };

/** A tool from {@link TOOL_JOBS}; a language's detection can report no other name, so none is dropped. */
export type Tool = (typeof TOOL_JOBS)[keyof typeof TOOL_JOBS][number];

/** Every tool of {@link TOOL_JOBS} once, in its order, as a module's `when.tools` may name them. */
export const TOOLS: readonly Tool[] = [...new Set(Object.values(TOOL_JOBS).flat())];

/** Frameworks detection reports, in this order. */
export const FRAMEWORKS = ['react', 'next', 'django', 'fastapi'] as const;

/** A framework from {@link FRAMEWORKS}. */
export type Framework = (typeof FRAMEWORKS)[number];

/** What a detected command is for, in table order. */
export const PURPOSES = ['build', 'test', 'lint', 'format', 'typecheck'] as const;

/** A purpose from {@link PURPOSES}. */
export type CommandPurpose = (typeof PURPOSES)[number];

/** A project command the kit built from fixed words, such as `pnpm run test`, and at most the plain name of a uv group. */
export interface DetectedCommand {
  readonly stack: Stack;
  readonly purpose: CommandPurpose;
  readonly command: string;
  /** Set when its script starts a watcher, such as `jest --watch`, which never exits on its own. */
  readonly watches?: true;
}

/** The Python project manager whose `run` prefixes Python commands; `pip` runs them bare. */
export type PythonManager = 'uv' | 'poetry' | 'pip';

/** The Claude Code files that were in the project before the kit wrote anything. */
export interface ClaudeSetup {
  readonly claudeMd: boolean;
  readonly agentsMd: boolean;
  readonly settings: boolean;
  readonly hooks: boolean;
  readonly skills: boolean;
}

/** Everything detection found in a project. */
export interface StackProfile {
  readonly stack: readonly Stack[];
  readonly languages: readonly Language[];
  /** The JS package manager, such as `npm` or `pnpm`, or null when the project has no package.json. */
  readonly packageManager: string | null;
  readonly pythonManager: PythonManager | null;
  readonly tools: ToolsByJob;
  readonly frameworks: readonly string[];
  /** Whether the root declares workspaces; reported only. */
  readonly monorepo: boolean;
  /**
   * Set when the root holds the loader of Yarn Plug'n'Play.
   * There is no `node_modules` then, so npm cannot run a script's tools and the hooks find none.
   */
  readonly pnp?: true;
  readonly commands: readonly DetectedCommand[];
  /** Project docs at the root that instructions may point to, such as `README.md`. */
  readonly docs: readonly string[];
  readonly claude: ClaudeSetup;
  /** Files detection could not read fully, such as malformed TOML; the rest of the profile still stands. */
  readonly warnings: readonly ProblemReport[];
}

/** What one language's detection contributes to a profile. */
export interface StackSignals {
  readonly languages: readonly Language[];
  readonly tools: readonly Tool[];
  readonly frameworks: readonly Framework[];
  readonly monorepo: boolean;
  readonly commands: readonly DetectedCommand[];
  readonly warnings: readonly ProblemReport[];
}

/** The detected languages and their package managers, such as `TypeScript and Python (npm, uv)`; empty for none. */
export function stackSummary(profile: StackProfile): string {
  const languages = profile.languages.map((language) => LANGUAGE_NAMES[language]).join(' and ');
  const managers = [profile.packageManager, profile.pythonManager].filter((name) => name !== null);
  return languages === '' || managers.length === 0 ? languages : `${languages} (${managers.join(', ')})`;
}

const WITH_RULES: readonly Language[] = ['typescript', 'javascript', 'python'];

/** The stack in effect as a screen names it, then each language that has no rules of its own; empty for none. */
export function shownLanguages(stack: readonly Stack[], { languages }: StackProfile): string {
  const others = languages.filter((language) => !WITH_RULES.includes(language));
  const named = others.map((language) => `${LANGUAGE_NAMES[language]} (without rules of its own)`);
  return [stackNames(stack), ...named].filter((name) => name !== '').join(', ');
}

/** The value as an object, or undefined when it is none, since project files may hold anything. */
export function recordOf(value: unknown): Readonly<Record<string, unknown>> | undefined {
  return isRecord(value) ? value : undefined;
}

/** The string items of a list, skipping anything else, or none when `value` is not a list. */
export function stringsOf(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

/** The items of `vocabulary` that were found, in its order, so a profile never depends on file order. */
export function inOrder<Item extends string>(vocabulary: readonly Item[], found: Iterable<string>): Item[] {
  const set = new Set(found);
  return vocabulary.filter((item) => set.has(item));
}
