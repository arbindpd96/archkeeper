const MARKED = /[\\/]node_modules[\\/]marked[\\/]lib[\\/]marked\.esm\.js$/;
const MARKED_HTML = 'class _Renderer {';
const MARKED_EXPORTS = 'export { _Hooks as Hooks,';
const LEXER_EXPORTS = 'export { _Lexer as Lexer, _Tokenizer as Tokenizer };\n';

/**
 * Leaves out the half of marked that turns tokens into HTML, which the kit never does.
 * Tree-shaking keeps it, because marked sets up an instance of everything when it loads.
 */
export function onlyMarkedLexer() {
  return {
    name: 'only-marked-lexer',
    transform: {
      filter: { id: MARKED },
      handler(code) {
        const start = code.indexOf(MARKED_HTML);
        if (start === -1 || code.indexOf(MARKED_EXPORTS) < start) {
          this.error('marked is laid out differently now: read it again and fix scripts/trim-bundle.mjs');
        }
        return { code: code.slice(0, start) + LEXER_EXPORTS, map: null };
      },
    },
  };
}

const COMMANDER = /[\\/]node_modules[\\/]commander[\\/]lib[\\/](command|option|argument)\.js$/;

const ONLY_USER_ARGS = `  _prepareUserArgs(argv, parseOptions) {
    if (!Array.isArray(argv) || parseOptions?.from !== 'user') {
      throw new Error("this build of commander parses only an array of arguments, with { from: 'user' }");
    }
    this.rawArgs = argv.slice();
    this._name = this._name || 'program';
    return argv.slice();
  }

`;
const NO_OWN_PROGRAMS = `  _executeSubCommand(subcommand) {
    throw new Error(\`\${subcommand.name()} would run as a program of its own, which this build of commander left out\`);
  }

`;
const NO_HOOKS = `  _chainOrCallHooks(promise) {
    return promise;
  }

  _chainOrCallSubCommandHook(promise) {
    return promise;
  }

`;

/**
 * What the kit never reaches in each file of commander: the lines from one method's first up to another's.
 * A third text stands in their place. A method that is gone cannot be called, so what only it could set is never read.
 * That holds for hooks, and for options that conflict, imply another or come from the environment.
 */
const COMMANDER_CUTS = {
  command: [
    ['  addCommand(cmd, opts) {', '  createArgument(name, description) {'],
    ['  addHelpCommand(helpCommand, deprecatedDescription) {', '  _getHelpCommand() {'],
    ['  hook(event, listener) {', '  exitOverride(fn) {'],
    ['  requiredOption(flags, description, parseArg, defaultValue) {', '  getOptionValue(key) {'],
    ['  getOptionValueSourceWithGlobals(key) {', '  parse(argv, parseOptions) {', ONLY_USER_ARGS],
    [
      '  _checkForMissingExecutable(executableFile, executableDir, subcommandName) {',
      '  _dispatchSubcommand(commandName, operands, unknown) {',
      NO_OWN_PROGRAMS,
    ],
    ['  _chainOrCallHooks(promise, event) {', '  _parseCommand(operands, unknown) {', NO_HOOKS],
    [
      '  _checkForConflictingLocalOptions() {',
      '  parseOptions(args) {',
      '  _checkForConflictingOptions() {}\n\n',
    ],
    ['  optsWithGlobals() {', '  error(message, errorOptions) {'],
    [
      '  _parseOptionsEnv() {',
      '  missingArgument(name) {',
      '  _parseOptionsEnv() {}\n\n  _parseOptionsImplied() {}\n\n',
    ],
    ['  _conflictingOption(option, conflictingOption) {', '  unknownOption(flag) {'],
    ['  commandsGroup(heading) {', '  _initOptionGroup(option) {'],
    ['  nameFromFilename(filename) {', '  helpInformation(contextOptions) {'],
  ],
  option: [
    ['  preset(arg) {', '  argParser(fn) {'],
    ['  choices(values) {', '  name() {'],
  ],
  argument: [['  choices(values) {', '  argRequired() {']],
};

const COMMANDER_MOVED =
  'commander is laid out differently now: read it again and fix scripts/trim-bundle.mjs';
const linesOf = (text) => text.split('\n').length - 1;

/**
 * Leaves out of commander what the kit never reaches, such as starting a subcommand as a program of its own.
 * Each command of the kit is an action in this program, and one declared the other way now stops with an error.
 * Empty lines fill each gap, so a source map of the bundle stays right.
 */
export function onlyReachedCommander() {
  return {
    name: 'only-reached-commander',
    transform: {
      filter: { id: COMMANDER },
      handler(code, id) {
        const [, file = ''] = COMMANDER.exec(id) ?? [];
        const trimmed = (COMMANDER_CUTS[file] ?? []).reduce((text, [from, upTo, instead = '']) => {
          const start = text.indexOf(`\n${from}\n`) + 1;
          const end = text.indexOf(`\n${upTo}\n`, start) + 1;
          if (start === 0 || end === 0) this.error(COMMANDER_MOVED);
          const gap = '\n'.repeat(Math.max(0, linesOf(text.slice(start, end)) - linesOf(instead)));
          return text.slice(0, start) + instead + gap + text.slice(end);
        }, code);
        return { code: trimmed, map: null };
      },
    },
  };
}

const LICENSE_COMMENT = /^\/\*![\s\S]*?\*\//gm;

/**
 * Keeps a license comment that a library repeats in each of its files only where it first stands.
 * Empty lines take the place of the others, so a source map of the bundle stays right.
 */
export function eachLicenseCommentOnce() {
  return {
    name: 'each-license-comment-once',
    renderChunk(code) {
      const seen = new Set();
      const once = code.replace(LICENSE_COMMENT, (comment) => {
        if (seen.has(comment)) return comment.replace(/[^\n]/g, '');
        seen.add(comment);
        return comment;
      });
      return once === code ? null : { code: once, map: null };
    },
  };
}

const COMMAND_TABLE = /[\\/]src[\\/]cli[\\/]commands\.ts$/;
const FOR_THE_README = new Set(['demo', 'internal']);

/** Lists the `demo` and `internal` fields below a syntax node. */
function readmeFieldsIn(node) {
  if (typeof node !== 'object' || node === null) return [];
  const inside = Object.values(node).flatMap(readmeFieldsIn);
  return node.type === 'Property' && FOR_THE_README.has(node.key.name) ? [...inside, node] : inside;
}

/**
 * Leaves out of the table of commands what says where the README shows each one, which the CLI never reads.
 * `scripts/check-demos.mjs` reads it from the source. Blanks take its place, so a source map of the bundle stays right.
 */
export function noDemoFields() {
  return {
    name: 'no-demo-fields',
    transform: {
      filter: { id: COMMAND_TABLE },
      handler(code) {
        const trimmed = readmeFieldsIn(this.parse(code, { lang: 'ts' })).reduce((text, { start, end }) => {
          const upTo = end + (/^\s*,/.exec(text.slice(end))?.[0].length ?? 0);
          return text.slice(0, start) + text.slice(start, upTo).replace(/[^\n]/g, ' ') + text.slice(upTo);
        }, code);
        return { code: trimmed, map: null };
      },
    },
  };
}

const BUDGETS = /[\\/]budgets\.json$/;

/** A JSON value without its `$comment` fields, at any depth. */
function withoutComments(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
  const kept = Object.entries(value).filter(([key]) => key !== '$comment');
  return Object.fromEntries(kept.map(([key, inside]) => [key, withoutComments(inside)]));
}

/** Leaves out of `budgets.json` the comments that tell a maintainer what each budget is; the CLI reads the numbers. */
export function noBudgetComments() {
  return {
    name: 'no-budget-comments',
    transform: {
      filter: { id: BUDGETS },
      handler(code) {
        return { code: JSON.stringify(withoutComments(JSON.parse(code))), map: null };
      },
    },
  };
}

const CORE_SOURCE = /[\\/]src[\\/]core[\\/].*\.ts$/;
const DESCRIBING = new Set(['described', 'listOf']);

/** Lists the descriptions that `described` and `listOf` calls below a syntax node give as a plain string. */
function descriptionsIn(node) {
  if (typeof node !== 'object' || node === null) return [];
  const inside = Object.values(node).flatMap(descriptionsIn);
  if (node.type !== 'CallExpression' || !DESCRIBING.has(node.callee.name)) return inside;
  const text = node.arguments[1];
  return typeof text?.value === 'string' ? [...inside, text] : inside;
}

/**
 * Empties the descriptions of schema fields, which the CLI never shows. `npm run schema` reads them from the sources.
 * Blanks take their place, so a source map of the bundle stays right.
 */
export function noSchemaDescriptions() {
  return {
    name: 'no-schema-descriptions',
    transform: {
      filter: { id: CORE_SOURCE, code: /\b(?:described|listOf)\(/ },
      handler(code) {
        const emptied = descriptionsIn(this.parse(code, { lang: 'ts' })).reduce(
          (text, { start, end }) =>
            `${text.slice(0, start)}''${' '.repeat(end - start - 2)}${text.slice(end)}`,
          code,
        );
        return { code: emptied, map: null };
      },
    },
  };
}
