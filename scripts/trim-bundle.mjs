import { createHash } from 'node:crypto';

/** The fingerprint of a library's file, by which a build knows the text that its cuts were read in. */
export const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const linesOf = (text) => text.split('\n').length - 1;

/**
 * A source text without each stretch from the line that starts with `from` up to the one that starts with `upTo`.
 * `instead` stands in its place, and empty lines fill the gap, so a source map of the bundle stays right.
 * Undefined when one of the lines is not there.
 */
export function withoutStretches(code, cuts) {
  return cuts.reduce((text, [from, upTo, instead = '']) => {
    const start = (text?.indexOf(`\n${from}`) ?? -1) + 1;
    const end = (text?.indexOf(`\n${upTo}`, start) ?? -1) + 1;
    if (start === 0 || end === 0) return undefined;
    const gap = '\n'.repeat(Math.max(0, linesOf(text.slice(start, end)) - linesOf(instead)));
    return text.slice(0, start) + instead + gap + text.slice(end);
  }, code);
}

const MARKED = /[\\/]node_modules[\\/]marked[\\/]lib[\\/]marked\.esm\.js$/;
const MARKED_HTML = 'class _Renderer {';
const LEXER_EXPORTS = 'export { _Lexer as Lexer, _Tokenizer as Tokenizer };\n';
const MARKED_READ = '9bc7455aa8792dd60fb9f2b7b5fe97acd2ad6ad808747b12992c441738549d0a';
const MARKED_CHANGED =
  "marked's lib/marked.esm.js has changed: read it again, then fix the cuts and its sha256 in scripts/trim-bundle.mjs";
const ONLY_PLAIN_RULES = `        const { gfm, pedantic, extensions } = this.options;
        if (gfm !== false || pedantic || extensions) {
            throw new Error('this build of marked lexes only with gfm: false and without pedantic or extensions');
        }
`;

/**
 * The rule sets of marked that the kit never picks, since it lexes with `gfm: false` as Claude Code does.
 * They are those for GFM, for pedantic, for line breaks and for extensions, with the three tokenizers only GFM has.
 * The first six rows are the small patterns that only these and the HTML half read.
 */
const MARKED_CUTS = [
  ['    listReplaceNesting: ', '    anyLine: '],
  ['    tableDelimiter: ', '    startATag: '],
  ['    pedanticHrefTitle: ', '    unicodeAlphaNumeric: '],
  ['    escapeTest: ', '    caret: '],
  ['    percentDecode: ', '    carriageReturn: '],
  ['    spaceLine: ', '    listItemRegex: '],
  ['const gfmTable = ', 'const escape$1 = '],
  ['const _punctuationGfmStrongEm = ', 'const blockSkip = '],
  ['const emStrongLDelimGfm = ', 'const emStrongRDelimAstCore = '],
  ['const emStrongRDelimAstGfm = ', 'const emStrongRDelimUnd = '],
  [
    'const inlinePedantic = {',
    'const escapeReplacements = {',
    'const block = { normal: blockNormal };\nconst inline = { normal: inlineNormal };\n',
  ],
  ['    table(src) {', '    lheading(src) {', '    table() { }\n'],
  ['    del(src) {', '    autolink(src) {', '    del() { }\n'],
  ['    url(src) {', '    inlineText(src) {', '    url() { }\n'],
  ['        if (this.options.pedantic) {', '        this.tokenizer.rules = rules;', ONLY_PLAIN_RULES],
  ['    static get rules() {', '    lex(src) {'],
  ['            if (this.options.extensions?.block?.some(', '            // newline'],
  ['            if (this.options.extensions?.startBlock) {', '            if (this.state.top && '],
  ['            if (this.options.extensions?.inline?.some(', '            // escape'],
  [
    '            if (this.options.extensions?.startInline) {',
    '            if (token = this.tokenizer.inlineText(',
  ],
];

/**
 * Leaves out the half of marked that turns tokens into HTML, which the kit never does, and the rules it never picks.
 * Tree-shaking keeps both, because marked sets up an instance of everything when it loads.
 * A lexer made with other options than the kit's stops with an error, and so does the build when marked has changed.
 */
export function onlyMarkedLexer() {
  return {
    name: 'only-marked-lexer',
    transform: {
      filter: { id: MARKED },
      handler(code) {
        const lexer = code.slice(0, code.indexOf(MARKED_HTML)) + LEXER_EXPORTS;
        const plain = withoutStretches(lexer, MARKED_CUTS);
        if (sha256(code) !== MARKED_READ || plain === undefined) this.error(MARKED_CHANGED);
        return { code: plain.replaceAll(/this\.options\.(?:pedantic|gfm|silent)\b/g, 'false'), map: null };
      },
    },
  };
}

const COMMANDER = /[\\/]node_modules[\\/]commander[\\/]lib[\\/](\w+)\.js$/;

/**
 * The sha256 of each file in commander's `lib/` as it was read for the cuts below, which are those of 15.1.0.
 * Another text may call what is cut, or put something new into a cut, so it stops the build until it is read.
 */
const COMMANDER_READ = {
  command: '99cecd3ca1720f9a9ae06c150a3b25e210d80713ae28591916b120319c228c2b',
  option: '94c2b305718c5fcf222d2977505ff320f2b6d6b76e629e4ddcff8708c9c32371',
  argument: 'a86c43174d904198b92ece266e97b6b711e640f3b89ac45291b682a753e145e4',
  help: 'e3c4c079a2596b233a38c1d57b52e08408da0adb258369487ce4d69b87fb7941',
  error: '98ac5e1b63894792fa7740e5fb2b79ef8c016d94fc41e55bb6ff85fff3346e72',
  suggestSimilar: 'eaa0c4bd9f4d51259c9107e65173f7de37a5413cbd5de39a5795d83d3c7deb3f',
};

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
const ONE_PARSE = `  saveStateBeforeParse() {
    this._savedState = true;
  }

  restoreStateBeforeParse() {
    throw new Error('this build of commander parses only once with each program');
  }

`;
const NEVER_MANDATORY = `  makeOptionMandatory(mandatory = true) {
    if (mandatory) throw new Error('this build of commander has no mandatory options');
    return this;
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
 * What the kit never reaches in each file of commander, from one method's first line up to another's; a third text stands
 * in its place. A method that is gone cannot be called, so what only it could set is never read. That holds for hooks,
 * and for options that conflict, imply another, must be given, repeat or come from the environment.
 */
const COMMANDER_CUTS = {
  command: [
    ['  showSuggestionAfterError(displaySuggestion = true) {', '  createArgument(name, description) {'],
    ['  addHelpCommand(helpCommand, deprecatedDescription) {', '  _getHelpCommand() {'],
    ['  hook(event, listener) {', '  exitOverride(fn) {'],
    ['  requiredOption(flags, description, parseArg, defaultValue) {', '  getOptionValue(key) {'],
    ['  setOptionValue(key, value) {', '  setOptionValueWithSource(key, value, source) {'],
    ['  getOptionValueSource(key) {', '  async parseAsync(argv, parseOptions) {', ONLY_USER_ARGS],
    [
      '  saveStateBeforeParse() {',
      '  _dispatchSubcommand(commandName, operands, unknown) {',
      ONE_PARSE + NO_OWN_PROGRAMS,
    ],
    ['  _chainOrCallHooks(promise, event) {', '  _parseCommand(operands, unknown) {', NO_HOOKS],
    [
      '  _checkForMissingMandatoryOptions() {',
      '  parseOptions(args) {',
      '  _checkForMissingMandatoryOptions() {}\n\n  _checkForConflictingOptions() {}\n\n',
    ],
    ['  optsWithGlobals() {', '  error(message, errorOptions) {'],
    [
      '  _parseOptionsEnv() {',
      '  missingArgument(name) {',
      '  _parseOptionsEnv() {}\n\n  _parseOptionsImplied() {}\n\n',
    ],
    ['  missingMandatoryOptionValue(option) {', '  unknownOption(flag) {'],
    ['  commandsGroup(heading) {', '  _initOptionGroup(option) {'],
    ['  nameFromFilename(filename) {', '  helpInformation(contextOptions) {'],
    ['  addHelpOption(option) {', '  help(contextOptions) {'],
  ],
  option: [
    ['  preset(arg) {', '  argParser(fn) {'],
    ['  makeOptionMandatory(mandatory = true) {', '  hideHelp(hide = true) {', NEVER_MANDATORY],
    ['  _collectValue(value, previous) {', '  name() {'],
  ],
  argument: [
    ['  _collectValue(value, previous) {', '  default(value, description) {'],
    ['  choices(values) {', '}'],
  ],
};

const COMMANDER_CHANGED =
  'has changed: read it again, then fix the cuts and its sha256 in scripts/trim-bundle.mjs';

/**
 * Leaves out of commander what the kit never reaches, such as starting a subcommand as a program of its own.
 * Each command of the kit is an action in this program, and one declared the other way now stops with an error.
 * The build stops when a file of commander is not the text that the cuts were read in.
 */
export function onlyReachedCommander() {
  return {
    name: 'only-reached-commander',
    transform: {
      filter: { id: COMMANDER },
      handler(code, id) {
        const [, file = ''] = COMMANDER.exec(id) ?? [];
        const trimmed = withoutStretches(code, COMMANDER_CUTS[file] ?? []);
        if (sha256(code) !== COMMANDER_READ[file] || trimmed === undefined) {
          this.error(`commander's lib/${file}.js ${COMMANDER_CHANGED}`);
        }
        return trimmed === code ? null : { code: trimmed, map: null };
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
