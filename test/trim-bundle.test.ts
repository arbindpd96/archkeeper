import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { type Command, Command as WholeCommand } from 'commander';
import { Lexer } from 'marked';
import { build, type Rolldown } from 'tsdown';
import { describe, expect, it } from 'vitest';
import {
  eachLicenseCommentOnce,
  noBudgetComments,
  noDemoFields,
  noSchemaDescriptions,
  onlyMarkedLexer,
  onlyReachedCommander,
} from '../scripts/trim-bundle.mjs';
import { COMMANDS } from '../src/cli/commands.js';
import { lexedTokens } from '../src/core/bounded-lexer.js';
import { REPO_ROOT, tempDir } from './helpers.js';

/** Bundles one source file with a plugin, and returns the path of the bundle. */
async function bundled(entry: string, plugin: Rolldown.Plugin): Promise<string> {
  const outDir = tempDir();
  await build({
    ...{ entry: { out: entry }, outDir, cwd: REPO_ROOT, config: false, logLevel: 'silent' },
    ...{ format: 'esm', platform: 'node', dts: false, plugins: [plugin], deps: { onlyBundle: false } },
  });
  return path.join(outDir, 'out.mjs');
}

describe('the schemas that the CLI bundles', () => {
  it('drop the description of a field and nothing else', async () => {
    const entry = path.join(REPO_ROOT, 'src/core/manifest-schema.ts');
    const program = readFileSync(await bundled(entry, noSchemaDescriptions()), 'utf8');
    expect(program).not.toContain('Options users set in the project config');
    expect(program).toContain('use kebab-case: lowercase letters, digits, single hyphens');
    expect(program).toContain('stay under the 10,000-character hook output limit');
    const count = (text: string): number => text.match(/\b(?:described|listOf)\(/g)?.length ?? 0;
    const whole = readFileSync(await bundled(entry, { name: 'nothing' }), 'utf8');
    expect(count(program)).toBe(count(whole));
  });
});

describe('what only a maintainer reads, which the CLI does not bundle', () => {
  it('leaves the demo fields out of the table of commands, and keeps each name and summary', async () => {
    const file = await bundled(path.join(REPO_ROOT, 'src/cli/commands.ts'), noDemoFields());
    const small = (await import(pathToFileURL(file).href)) as { COMMANDS: readonly object[] };
    expect(COMMANDS.some(({ demo }) => demo !== undefined)).toBe(true);
    expect(COMMANDS.some(({ internal }) => internal === true)).toBe(true);
    expect(small.COMMANDS).toEqual(
      COMMANDS.map(({ name, was, summary, short, takes }) => ({ name, was, summary, short, takes })),
    );
    expect(small.COMMANDS.filter((command) => 'demo' in command || 'internal' in command)).toEqual([]);
  });

  it('leaves the comments out of budgets.json, and keeps each number', async () => {
    const budgets = path.join(REPO_ROOT, 'budgets.json');
    const entry = path.join(tempDir(), 'entry.mjs');
    const from = `${JSON.stringify(budgets)} with { type: 'json' }`;
    writeFileSync(entry, `import budgets from ${from};\nexport default budgets;\n`);
    const file = await bundled(entry, noBudgetComments());
    const small = (await import(pathToFileURL(file).href)) as { default: unknown };
    const whole = readFileSync(budgets, 'utf8');
    const numbers: unknown = JSON.parse(whole, (key, value: unknown) =>
      key === '$comment' ? undefined : value,
    );
    expect(whole).toContain('$comment');
    expect(readFileSync(file, 'utf8')).not.toContain('$comment');
    expect(small.default).toEqual(numbers);
  });
});

describe('the license comments that the CLI bundles', () => {
  it('stand once each, and the code below each stays', async () => {
    const folder = tempDir();
    const comment = '/*!\n* Copyright (c) Somebody\n*/';
    writeFileSync(path.join(folder, 'a.mjs'), `${comment}\nexport const a = 1;\n`);
    writeFileSync(path.join(folder, 'b.mjs'), `${comment}\nexport const b = 2;\n`);
    const entry = path.join(folder, 'entry.mjs');
    writeFileSync(entry, "export { a } from './a.mjs';\nexport { b } from './b.mjs';\n");
    const whole = readFileSync(await bundled(entry, { name: 'nothing' }), 'utf8');
    const program = readFileSync(await bundled(entry, eachLicenseCommentOnce()), 'utf8');
    expect(whole.split(comment)).toHaveLength(3);
    expect(program.split(comment)).toHaveLength(2);
    const second = whole.lastIndexOf(comment);
    const withoutSecond = whole.slice(0, second) + whole.slice(second + comment.length);
    expect(program.replaceAll(/\s+/g, ' ')).toBe(withoutSecond.replaceAll(/\s+/g, ' '));
  });
});

/** Bundles commander with what the kit never reaches left out, and returns the bundle's path and its Command. */
async function smallCommander(): Promise<{ file: string; Command: typeof Command }> {
  const entry = path.join(tempDir(), 'entry.mjs');
  const commander = path.join(REPO_ROOT, 'node_modules/commander/index.js');
  writeFileSync(entry, `export { Command } from ${JSON.stringify(commander)};\n`);
  const file = await bundled(entry, onlyReachedCommander());
  const small = (await import(pathToFileURL(file).href)) as { Command: typeof Command };
  return { file, Command: small.Command };
}

/** A program shaped like the kit's, which tells `say` what ran: flags for all, old names, arguments, subcommands. */
function shaped(Kind: typeof Command, say: (text: string) => void): Command {
  const program = new Kind('tool')
    .version('1.2.3', '-v, --version', 'Print the version')
    .helpOption('-h, --help', 'Print this help')
    .helpCommand(false)
    .option('-C, --cwd <dir>', 'Run in <dir>')
    .option('-y, --yes', 'Answer yes')
    .showHelpAfterError('Try: tool --help')
    .exitOverride()
    .configureOutput({ writeOut: say, writeErr: say });
  const setup = program.command('setup').aliases(['init']).description('Set it up');
  setup
    .option('--preset <name>', 'The preset')
    .option('--agents <list>', 'Other agents', (list: string) => list.split(','))
    .addOption(setup.createOption('--modules <list>').hideHelp())
    .addHelpText('after', 'Exit codes: 0 or 1')
    .action((flags: object) => {
      say(`setup ${JSON.stringify(flags)} ${JSON.stringify(program.opts())}`);
    });
  const parts = program.command('parts').argument('[action]', 'on or off').argument('[id]', 'The part');
  parts.action((action?: string, id?: string) => {
    say(`parts ${String(action)} ${String(id)}`);
  });
  const design = program.command('design').description('Design tokens');
  design
    .command('check')
    .alias('validate')
    .action(() => {
      say('design check');
    });
  design
    .command('import')
    .argument('<file>', 'An export')
    .action((file: string) => {
      say(`design import ${file}`);
    });
  return program;
}

/** Everything one command line makes a program say, and the code it ends with. */
async function ran(Kind: typeof Command, line: string): Promise<string[]> {
  const said: string[] = [];
  const program = shaped(Kind, (text) => said.push(text));
  try {
    await program.parseAsync(line === '' ? [] : line.split(' '), { from: 'user' });
    return [...said, 'ended'];
  } catch (error) {
    // Each build of commander has an error class of its own, so the fields tell what it is.
    const { code, exitCode } = error as { code?: unknown; exitCode?: unknown };
    return [...said, typeof code === 'string' ? `${code} ${String(exitCode)}` : String(error)];
  }
}

const LINES = [
  'setup --preset small --yes',
  'init --agents a,b --modules x -y',
  '-C there parts on knowledge',
  'parts',
  'parts a b c',
  'design validate',
  'design import tokens.json',
  'design import',
  'design help',
  'design help import',
  'design',
  '',
  '--help',
  'setup --help',
  'design import -h',
  '--version',
  'setpu',
  'design chekc',
  'setup --prest x',
  'setup --preset',
  'setup --preset=full --cwd=here',
  'setup -- --preset',
];

const GONE = [
  ...['addCommand', 'addHelpCommand', 'hook', 'requiredOption', 'combineFlagAndOptionalValue'],
  ...['allowUnknownOption', 'allowExcessArguments', 'enablePositionalOptions', 'passThroughOptions'],
  ...['storeOptionsAsProperties', 'getOptionValueSourceWithGlobals', 'optsWithGlobals', 'commandsGroup'],
  ...['optionsGroup', 'nameFromFilename', 'executableDir', 'showSuggestionAfterError', 'setOptionValue'],
  ...['getOptionValueSource', 'parse', 'missingMandatoryOptionValue', 'addHelpOption'],
];

describe('the commander that the CLI bundles', () => {
  it.each(LINES)('answers "%s" as the whole library does', async (line) => {
    const small = await smallCommander();
    const whole = await ran(WholeCommand, line);
    expect(whole.length).toBeGreaterThan(0);
    expect(await ran(small.Command, line)).toEqual(whole);
  });

  it('has none of the methods that the kit never calls, and parses only the arguments of a user', async () => {
    const small = await smallCommander();
    const program = new small.Command();
    expect(GONE.filter((name) => name in program)).toEqual([]);
    expect(GONE.filter((name) => !(name in new WholeCommand()))).toEqual([]);
    const option = program.createOption('--one');
    const ofOptions = ['preset', 'conflicts', 'implies', 'env', 'choices', '_collectValue'];
    expect(ofOptions.filter((name) => name in option)).toEqual([]);
    const argument = program.createArgument('<one>');
    const ofArguments = ['choices', 'argRequired', 'argOptional', '_collectValue'];
    expect(ofArguments.filter((name) => name in argument)).toEqual([]);
    await expect(program.parseAsync(['node', 'tool'])).rejects.toThrow(
      "only an array of arguments, with { from: 'user' }",
    );
  });

  it('parses once with each program, and says so the second time', async () => {
    const small = await smallCommander();
    const program = new small.Command().argument('[one]').action(() => undefined);
    await program.parseAsync(['a'], { from: 'user' });
    await expect(program.parseAsync(['b'], { from: 'user' })).rejects.toThrow('parses only once');
  });

  it('runs a command as an action, and cannot start one as a program of its own', async () => {
    const small = await smallCommander();
    const greeted: string[] = [];
    const both = (): Command => {
      const program = new small.Command().exitOverride();
      program.command('greet <name>').action((name: string) => {
        greeted.push(name);
      });
      return program.command('own', 'a program of its own');
    };
    await both().parseAsync(['greet', 'Ada'], { from: 'user' });
    expect(greeted).toEqual(['Ada']);
    await expect(both().parseAsync(['own'], { from: 'user' })).rejects.toThrow(
      'own would run as a program of its own',
    );
    expect(readFileSync(small.file, 'utf8')).not.toContain('incrementNodeInspectorPort');
  });

  it.each([
    ['command.js', '  hook(event, listener) {', 'inside a cut'],
    ['command.js', '  parseOptions(args) {', 'outside every cut'],
    ['help.js', '  visibleCommands(cmd) {', 'where nothing is cut'],
  ])('fails the build when %s has a line more below "%s", %s', async (name, line) => {
    const folder = path.join(tempDir(), 'node_modules/commander/lib');
    const read = readFileSync(path.join(REPO_ROOT, 'node_modules/commander/lib', name), 'utf8');
    const changed = read.replace(`\n${line}\n`, `\n${line}\n    this.added = true;\n`);
    expect(changed).not.toBe(read);
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, name), changed);
    const build = bundled(path.join(folder, name), onlyReachedCommander());
    await expect(build).rejects.toThrow(`lib/${name} has changed: read it again`);
  });
});

const MARKED_FILE = path.join(REPO_ROOT, 'node_modules/marked/lib/marked.esm.js');

/** Bundles marked with what the kit never reaches left out, and returns the bundle's path and its Lexer. */
async function smallMarked(): Promise<{ file: string; Lexer: typeof Lexer }> {
  const entry = path.join(tempDir(), 'entry.mjs');
  writeFileSync(entry, `export { Lexer } from ${JSON.stringify(MARKED_FILE)};\n`);
  const file = await bundled(entry, onlyMarkedLexer());
  const small = (await import(pathToFileURL(file).href)) as { Lexer: typeof Lexer };
  return { file, Lexer: small.Lexer };
}

const ONLY_GFM = [
  '| a | b |\n| - | - |\n| 1 | 2 |',
  'A ~~struck~~ word, a bare https://example.com/page and www.example.com.',
  '- [ ] open\n- [x] done',
  'Mail me@example.com, a line\nbreak and **strong~text** with a tilde.',
].join('\n\n');

describe('the marked that the CLI bundles', () => {
  const texts = ['README.md', 'CONTRIBUTING.md', 'AGENTS.md', 'docs/architecture.md', 'docs/guards.md'];
  const lex = (Lexer_: typeof Lexer, text: string): string =>
    JSON.stringify(new Lexer_({ gfm: false }).lex(text));

  it('lexes as the whole library does, in the lexer of the kit too, and cannot render', async () => {
    const small = await smallMarked();
    const own = await bundled(path.join(REPO_ROOT, 'src/core/bounded-lexer.ts'), onlyMarkedLexer());
    const kit = (await import(pathToFileURL(own).href)) as { lexedTokens: typeof lexedTokens };
    for (const name of texts) {
      const text = `${readFileSync(path.join(REPO_ROOT, name), 'utf8')}\n\n${ONLY_GFM}`;
      expect(lex(small.Lexer, text), name).toBe(lex(Lexer, text));
      expect(JSON.stringify(kit.lexedTokens(text)), name).toBe(JSON.stringify(lexedTokens(text)));
    }
    expect(readFileSync(small.file, 'utf8')).not.toMatch(/class _?(?:Renderer|Parser|Marked)\b/);
  });

  it('reads what only GFM knows as the whole library does without GFM, and holds no rule of GFM', async () => {
    const small = await smallMarked();
    expect(JSON.stringify(new Lexer().lex(ONLY_GFM))).toMatch(/"type":"table".*"type":"del"/);
    expect(lex(Lexer, ONLY_GFM)).not.toMatch(/"type":"(?:table|del)"/);
    expect(lex(small.Lexer, ONLY_GFM)).toBe(lex(Lexer, ONLY_GFM));
    const rules = /\b(?:blockGfm|blockPedantic|inlineGfm|inlineBreaks|inlinePedantic|gfmTable)\b/;
    expect(readFileSync(MARKED_FILE, 'utf8')).toMatch(rules);
    expect(readFileSync(small.file, 'utf8')).not.toMatch(rules);
  });

  it('stops a lexer that is made with other options than the kit gives', async () => {
    const small = await smallMarked();
    expect(() => new small.Lexer()).toThrow('lexes only with gfm: false');
    expect(() => new small.Lexer({ gfm: true })).toThrow('lexes only with gfm: false');
    expect(() => new small.Lexer({ gfm: false, pedantic: true })).toThrow('without pedantic');
    const extensions = { renderers: {}, childTokens: {} };
    expect(() => new small.Lexer({ gfm: false, extensions })).toThrow('or extensions');
  });

  it('fails the build when marked has a line more', async () => {
    const folder = path.join(tempDir(), 'node_modules/marked/lib');
    const read = readFileSync(MARKED_FILE, 'utf8');
    const changed = read.replace('\nclass _Lexer {\n', '\nclass _Lexer {\n    added = true;\n');
    expect(changed).not.toBe(read);
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, 'marked.esm.js'), changed);
    const build = bundled(path.join(folder, 'marked.esm.js'), onlyMarkedLexer());
    await expect(build).rejects.toThrow('lib/marked.esm.js has changed: read it again');
  });
});
