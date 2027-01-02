import type { Kind } from './ledger.js';

/** What a check looks at. */
export type CheckKind = Exclude<Kind, 'commit'>;

const ASSIGNMENT = /^\w+=/;

// What may stand before any command: a loop or a condition, a setting, and programs that only start another one.
const BEFORE_COMMAND = new RegExp(
  `^(?:(?:${[
    String.raw`\{|do|if|while|until|time|nohup|command|--|\w+=\S*`,
    // A value starts with no `-`, so each option is read in one way only and a long line takes no longer.
    String.raw`env(?: -u [^\s-]\S*| -\S+)*`,
    String.raw`g?timeout(?: -[ks] [^\s-]\S*| -\S+)* \d[\d.]*[smhd]?`,
    // What a Mac without `timeout` uses instead.
    String.raw`perl -e alarm_\d+;_?exec\S*`,
    String.raw`mise (?:exec|x)(?: \S+)*? --`,
  ].join('|')}) )+`,
);
// What may stand before a tool, each with its options, such as `python -m`, `uv run` or `npx --no-install`.
const BEFORE_TOOL =
  /^(?:(?:npx|pnpx|bunx|uvx|exec|dlx|run|uv|poetry|pipenv|pdm|hatch|bundle|npm exec|pnpm|yarn|bun|python[\d.]*|py|go run|go tool|valgrind)(?: (?:--(?:with|from|group|extra|python|package)|-p) [^\s-]\S*| -\S+)* )+/;

const SCRIPT_RUNNER = /^(?:npm|pnpm|yarn|bun|make|just|task|rake|composer|mise)$/;
const RUN = /^(?:run|run-script)$/;
const NO_SCRIPT = /^(?:-.*|\w+=.*|\d+)$/;
// An option that takes the word after it. `pnpm -w` takes none.
const TAKES_WORD =
  /^(?:npm (?:--prefix|-C|-w|--workspace)|pnpm (?:-C|--dir|-F|--filter)|yarn --cwd|bun (?:--cwd|-F|--filter)|make (?:-C|-f)|just -[fd])$/;
// `npm ci` installs; only `npm run ci` runs a script of that name.
const INSTALLS = /^(?:npm|pnpm|bun) ci$/;

const SCRIPTS: readonly (readonly [CheckKind, RegExp])[] = [
  ['types', /^(?:type-?check|types|tsc|vet|check:types)\b/],
  ['lint', /^(?:lint|eslint|biome|check:lint|format:check|fmt:check|style)\b/],
  ['build', /^(?:build|compile|bundle)\b/],
  ['test', /^(?:tests?|t|e2e|unit|spec|coverage|check|ci|verify|validate)\b/],
];

const TOOLS: readonly (readonly [CheckKind, RegExp])[] = [
  ['test', /^(?:vitest|jest|mocha|ava|pytest|py\.test|tox|nox|unittest|phpunit|rspec) /],
  ['test', /^(?:go(?: -C \S+)?|cargo(?: \+\S+)?|dotnet|deno|bun|playwright|manage\.py) test /],
  ['test', /^(?:cargo nextest|cypress run|node (?:-\S+ )*--test) /],
  ['test', /^mvnw? (?:\S+ )*?(?:test|verify|install) /],
  ['test', /^gradlew? (?:\S+ )*?\S*\b(?:test|check) /],
  ['types', /^(?:tsc|vue-tsc|mypy|pyright|ty check|cargo(?: \+\S+)? check|go(?: -C \S+)? vet) /],
  ['lint', /^(?:eslint|oxlint|flake8|pylint|rubocop|stylelint|staticcheck) /],
  ['lint', /^(?:golangci-lint run|ruff check|biome (?:check|lint|ci)|cargo(?: \+\S+)? clippy) /],
  ['lint', /^(?:prettier (?:\S+ )*?(?:--check|-c)|ruff format (?:\S+ )*?--check) /],
  ['build', /^(?:tsdown|tsup|rollup|webpack|esbuild) /],
  ['build', /^(?:vite|next|cargo(?: \+\S+)?|go(?: -C \S+)?|dotnet) build /],
  ['build', /^(?:mvnw? (?:\S+ )*?(?:package|compile)|gradlew? (?:\S+ )*?\S*\bbuild) /],
];

// A script named after a check that does something else, such as `check-updates`, `test:clean` or a file of code.
const OTHER_WORK =
  /^check-(?:updates?|platform-reqs)$|^ci[-:](?:deploy|release|publish|install)$|^(?!build|compile|bundle).*(?:[-:](?:clean|prepare|generate|setup|open)|-data)$|\.[cm]?[jt]sx?$/;

// It prints something or sets a tool up, and checks nothing.
const ONLY_TELLS = new RegExp(
  [
    ' (?:--version|--help|-h|--dry-run|--init|--print-config|--show-?[Cc]onfig|--show-settings|--show-files) ',
    ' (?:--collect-only|--co|--list|--list-?[Tt]ests|--fixtures|--markers|--clear-?[Cc]ache) ',
    String.raw`^make (?:\S+ )*?-\w*n\w* `,
    String.raw`(?:^| )(?:(?:jest|tsc|eslint) -v|mypy -V|(?:tox|nox) -l|vitest (?:list|init)) `,
    String.raw`(?:^| )(?:tsc (?:\S+ )*?--clean |go (?:\S+ )*?-list[ =])`,
  ].join('|'),
);
// It compiles the tests and runs none, as a benchmark of Go does with a pattern that fits no test.
const ONLY_BUILDS =
  / (?:--no-run|-DskipTests|-Dmaven\.test\.skip)[ =]|^go (?:\S+ )*?(?:-c|-run[ =](?:\^\$|[xX]+|NONE)) /;

// A file that output goes to, such as `build.log`, names no target.
function isRedirection(word: string, before = ''): boolean {
  return /^(?:\d*|&)[<>]/.test(word) || /^(?:\d*|&)(?:<|>>?[|&]?)$/.test(before);
}

// Each word without its folder, its version and its blanks, so that the words can be matched as one text.
function plainWord(word: string): string {
  const isName = !word.startsWith('-') && !ASSIGNMENT.test(word);
  const name = isName
    ? word.replace(/^.*[\\/](?=.)/, '').replace(/(?:\.(?:exe|cmd)|(?!^)@[\w.^~-]+)$/i, '')
    : word;
  return name.replace(/\s/g, '_');
}

function scriptKind(text: string): CheckKind | undefined {
  const [runner = '', ...rest] = text.trim().split(' ');
  if (!SCRIPT_RUNNER.test(runner)) return undefined;
  const words = rest.filter((word, at) => {
    return !NO_SCRIPT.test(word) && !TAKES_WORD.test(`${runner} ${rest[at - 1] ?? ''}`);
  });
  if (INSTALLS.test(`${runner} ${words[0] ?? ''}`)) return undefined;
  const names = words.filter((word) => !RUN.test(word));
  // Each word of make is a target; of the others only the first one names a script.
  const targets = (runner === 'make' ? names : names.slice(0, 1)).filter((name) => !OTHER_WORK.test(name));
  return SCRIPTS.find(([, script]) => targets.some((target) => script.test(target)))?.[0];
}

function toolKind(text: string): CheckKind | undefined {
  const tool = text.replace(BEFORE_TOOL, '');
  const kind = TOOLS.find(([, pattern]) => pattern.test(tool))?.[0];
  return kind === 'test' && ONLY_BUILDS.test(tool) ? 'build' : kind;
}

/** What a command checks, or undefined when it is no check. `extra` holds whole commands that count as tests. */
export function kindOf(words: readonly string[], extra: readonly string[]): CheckKind | undefined {
  const first = words.findIndex((word) => !ASSIGNMENT.test(word));
  if (first === -1) return undefined;
  if (extra.includes(words.slice(first).join(' '))) return 'test';
  const plain = words.filter((word, at) => !isRedirection(word, words[at - 1])).map(plainWord);
  const text = `${plain.join(' ')} `.replace(BEFORE_COMMAND, '');
  return ONLY_TELLS.test(text) ? undefined : (scriptKind(text) ?? toolKind(text));
}
