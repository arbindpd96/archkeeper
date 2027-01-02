import type { Kind } from './ledger.js';

/** What a check looks at. */
export type CheckKind = Exclude<Kind, 'commit'>;

const ASSIGNMENT = /^\w+=/;
// A value starts with no `-`, so each option is read in one way only and a long line takes no longer.
const OPTIONS = String.raw`(?: (?:-[egknpsuvw]|--(?:env|user|workdir|name)) [^\s-]\S*| -\S+)*`;

// What may stand before any command: a loop or a condition, a setting, and programs that only start another one.
const BEFORE_COMMAND = new RegExp(
  `^(?:(?:${[
    String.raw`\{|do|if|while|until|time|nohup|command|--|\w+=\S*`,
    String.raw`g?timeout${OPTIONS} \d[\d.]*[smhd]?`,
    // What a Mac without `timeout` uses instead.
    String.raw`perl -e alarm_\d+;_?exec\S*`,
    String.raw`mise (?:exec|x)(?: \S+)*? --`,
    `(?:env|sudo|winpty|xvfb-run|dotenv|conda run)${OPTIONS}`,
    // The last word is the container or the image.
    String.raw`(?:docker|podman|kubectl)\S*(?: \S+){0,4}? (?:exec|run)${OPTIONS} [^\s-]\S*`,
  ].join('|')}) )+`,
);
// What may stand before a tool, each with its options, such as `python -m`, `uv run` or `npx --no-install`.
const BEFORE_TOOL =
  /^(?:(?:npx|pnpx|bunx|uvx|exec|dlx|run|uv|poetry|pipenv|pdm|hatch|bundle|npm exec|pnpm|yarn|bun|python[\d.]*|py|go run|go tool|valgrind)(?: (?:--(?:with|from|group|extra|python|package)|-p) [^\s-]\S*| -\S+)* )+/;

const SCRIPT_RUNNER =
  /^(?:npm|pnpm|rush-pnpm|yarn|bun|nub|aube|upm|vlt|make|just|task|rake|composer|mise|turbo|nx)$/;
const BEFORE_RUNNER =
  /^(?:deno (?=task )|bundle exec |(?:npx|bunx|yarn|pnpm)(?: exec| -\S+)* (?=(?:turbo|nx) ))/;
// Each word after these is a target; after the others only the first one names a script.
const MANY_TARGETS = /^(?:make|turbo|task|rake|nx (?:run-many|affected)) /;
const RUN = /^(?:run|run-script|run-many|affected|workspace)$/;
const NO_SCRIPT = /^(?:-.*|\w+=.*|\d+)$/;
// An option that takes the word after it. `pnpm -w` takes none.
const TAKES_WORD =
  /^(?:npm (?:--prefix|-C|-w|--workspace)|(?:pnpm|turbo) (?:-C|--dir|-F|--filter)|nx (?:-p|--projects|--exclude)|yarn (?:--cwd|workspace)|bun (?:--cwd|-F|--filter)|make (?:-C|-f)|just -[fd])$/;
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
  ['test', /^gradlew? (?:-x \S+ |(?!-x )\S+ )*?(?!-x )\S*\btest /],
  ['test', /^gradlew? (?!(?:\S+ )*?-x \S*\b(?:test|check) )(?:\S+ )*?\S*\b(?:check|build) /],
  ['test', /^zig (?:build (?:--summary [^\s-]\S* |-\S+ )*)?test /],
  ['types', /^(?:tsc|vue-tsc|mypy|pyright|ty check|cargo(?: \+\S+)? check|go(?: -C \S+)? vet) /],
  ['lint', /^(?:eslint|oxlint|flake8|pylint|rubocop|stylelint|staticcheck) /],
  ['lint', /^(?:golangci-lint run|ruff check|biome (?:check|lint|ci)|cargo(?: \+\S+)? clippy) /],
  ['lint', /^(?:prettier (?:\S+ )*?(?:--check|-c)|ruff format (?:\S+ )*?--check) /],
  // `build` alone is what is left of `uv build`, `poetry build` and `python -m build`.
  ['build', /^(?:tsdown|tsup|rollup|webpack|esbuild|build) /],
  ['build', /^(?:vite|next|cargo(?: \+\S+)?|go(?: -C \S+)?|dotnet) build /],
  ['build', /^zig build (?:--summary [^\s-]\S* |(?!--summary )-\S+ |install )*$/],
  ['build', /^(?:mvnw? (?:\S+ )*?(?:package|compile)|gradlew? (?:\S+ )*?\S*\b(?:check|build)) /],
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
    String.raw`(?:^| )(?:(?:jest|tsc|eslint) -v|mypy -V|(?:tox|nox) -l|vitest (?:list|init)|zig build (?:-l|--list-steps)) `,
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
    ? word.replace(/^.*[\\/](?=.)/, '').replace(/(?:\.(?:exe|cmd|bat)|(?!^)@[\w.^~-]+)$/i, '')
    : word;
  return name.replace(/\s/g, '_');
}

function scriptKinds(text: string): CheckKind[] {
  // `nx run api:test` names the project first.
  const own = text
    .trim()
    .replace(BEFORE_RUNNER, '')
    .replace(/^nx run \S+?:/, 'nx ');
  const [runner = '', ...rest] = own.split(' ');
  if (!SCRIPT_RUNNER.test(runner)) return [];
  const words = rest.filter((word, at) => {
    return !NO_SCRIPT.test(word) && !TAKES_WORD.test(`${runner} ${rest[at - 1] ?? ''}`);
  });
  if (INSTALLS.test(`${runner} ${words[0] ?? ''}`)) return [];
  const names = words.filter((word) => !RUN.test(word));
  const targets = (MANY_TARGETS.test(own) ? names : names.slice(0, 1)).filter(
    (name) => !OTHER_WORK.test(name),
  );
  return SCRIPTS.filter(([, script]) => targets.some((target) => script.test(target))).map(([kind]) => kind);
}

function toolKind(text: string): CheckKind | undefined {
  const tool = text.replace(BEFORE_TOOL, '');
  const kind = TOOLS.find(([, pattern]) => pattern.test(tool))?.[0];
  return kind === 'test' && ONLY_BUILDS.test(tool) ? 'build' : kind;
}

const textOf = (words: readonly string[]): string =>
  `${words.map(plainWord).join(' ')} `.replace(BEFORE_COMMAND, '');

/** The line that `bash -c "…"` or `cmd /c …` runs, also in a container, and no text for any other command. */
export function shellLine(words: readonly string[]): string {
  const at = words.findIndex((word) => /^(?:-[a-z]*c|-command|\/\/?c)$/i.test(word));
  if (at === -1) return '';
  const shell = textOf(words.slice(0, at));
  if (/^(?:ba|z)?sh $/.test(shell)) return words[at + 1] ?? '';
  // The empty command at the end hides the result, since PowerShell may hand back another one.
  const isWindows = /^(?:cmd|powershell|pwsh) /i.test(shell);
  return isWindows
    ? `${words
        .slice(at + 1)
        .join(' ')
        .replaceAll('\\', '/')}; :`
    : '';
}

const DETACHED = new RegExp(
  String.raw`(?:^| )(?:docker|podman)\S*(?: \S+){0,4}? (?:exec|run)${OPTIONS} -(?:\w*d\w*|-detach(?:=true)?) `,
);

/** Whether a command only starts its container, as `docker run -d` does, so that nobody knows how it ends. */
export function onlyStarts(words: readonly string[]): boolean {
  return DETACHED.test(`${words.map(plainWord).join(' ')} `);
}

/** What a command checks, with tests last. `extra` holds whole commands that count as tests. */
export function kindsOf(words: readonly string[], extra: readonly string[]): CheckKind[] {
  const first = words.findIndex((word) => !ASSIGNMENT.test(word));
  if (first === -1) return [];
  if (extra.includes(words.slice(first).join(' '))) return ['test'];
  const text = textOf(words.filter((word, at) => !isRedirection(word, words[at - 1])));
  if (ONLY_TELLS.test(text)) return [];
  const scripts = scriptKinds(text);
  const tool = toolKind(text);
  return scripts.length > 0 || tool === undefined ? scripts : [tool];
}
