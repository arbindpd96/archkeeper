import { describe, expect, it } from 'vitest';
import { ArchkeeperError, ManifestError } from '../src/core/errors.js';
import { loadModule } from '../src/core/loader.js';
import { entry, type ManifestData, memoryReader, richManifest, richSources } from './kit-fixtures.js';

type Change = (manifest: ManifestData) => void;

function load(change: Change): ManifestError {
  const manifest = richManifest();
  change(manifest);
  const read = memoryReader({ 'modules/rich/module.json': JSON.stringify(manifest), ...richSources() });
  try {
    loadModule('rich', read);
  } catch (error) {
    if (error instanceof ManifestError) return error;
    throw error;
  }
  throw new Error('the manifest loaded without an error');
}

const hook = (m: ManifestData, index: number): Record<string, unknown> => entry(m, 'hooks', index);
const file = (m: ManifestData, index: number): Record<string, unknown> => entry(m, 'files', index);
const option = (m: ManifestData, name: string): Record<string, unknown> => entry(m, 'options', name);

describe('module manifest schema', () => {
  it('accepts a manifest that uses every field, and fills the defaults', () => {
    const manifest = richManifest();
    delete manifest.conflicts;
    const read = memoryReader({ 'modules/rich/module.json': JSON.stringify(manifest), ...richSources() });
    const loaded = loadModule('rich', read);
    expect(loaded.manifest.conflicts).toEqual([]);
    expect(loaded.manifest.hooks).toHaveLength(2);
    expect(loaded.file).toBe('modules/rich/module.json');
  });

  it.each<[string, Change, string, string]>([
    ['an unknown key', (m) => (m.extra = 1), 'extra', 'remove it'],
    ['a newer schemaVersion', (m) => (m.schemaVersion = 2), 'schemaVersion', 'set schemaVersion to 1'],
    ['a missing description', (m) => delete m.description, 'description', 'add it as a string'],
    ['a description over two lines', (m) => (m.description = 'a\nb'), 'description', 'write one line'],
    ['an id that is not kebab-case', (m) => (m.id = 'Rich_Module'), 'id', 'use kebab-case'],
    ['a requires entry that is not an id', (m) => (m.requires = ['Base']), 'requires[0]', 'use kebab-case'],
    [
      'a hook event outside the allowlist',
      (m) => (hook(m, 0).event = 'Notification'),
      'hooks[0].event',
      '"Stop"',
    ],
    ['once on a hook', (m) => (hook(m, 0).once = true), 'hooks[0].once', 'only skill frontmatter honours it'],
    [
      'a retired allow rule, which no module could have written',
      (m) => (m.retiredEntries = { permissions: { allow: ['Read(**)'] } }),
      'retiredEntries.permissions.allow',
      'remove it',
    ],
    [
      'a retired MCP server name that is not one',
      (m) => (m.retiredEntries = { mcpServers: ['old docs'] }),
      'retiredEntries.mcpServers[0]',
      'use letters, digits, _ and -',
    ],
    [
      'if on a non-tool event',
      (m) => (hook(m, 1).if = 'Bash(x)'),
      'hooks[1].if',
      'never runs on a non-tool event',
    ],
    [
      'a matcher on a Stop hook',
      (m) => (m.hooks = [{ event: 'Stop', matcher: 'x', script: 'dist/hooks/guard-bash.mjs', timeout: 60 }]),
      'hooks[0].matcher',
      'Stop has none',
    ],
    [
      'a shell-form hook command',
      (m) => (hook(m, 0).command = 'node x.mjs'),
      'hooks[0].command',
      'remove it',
    ],
    [
      'a hook script outside dist/hooks',
      (m) => (hook(m, 0).script = 'scripts/x.mjs'),
      'hooks[0].script',
      'dist/hooks/',
    ],
    [
      'a hook script that climbs out',
      (m) => (hook(m, 0).script = 'dist/hooks/../x.mjs'),
      'hooks[0].script',
      'dist/hooks/',
    ],
    ['a zero hook timeout', (m) => (hook(m, 0).timeout = 0), 'hooks[0].timeout', 'at least 1'],
    ['a hook timeout over 600 s', (m) => (hook(m, 0).timeout = 601), 'hooks[0].timeout', 'at most 600'],
    ['an absolute target path', (m) => (file(m, 1).to = '/etc/notes.md'), 'files[1].to', 'forward slashes'],
    ['a drive-letter target path', (m) => (file(m, 1).to = 'C:/notes.md'), 'files[1].to', 'forward slashes'],
    [
      'a target path with ..',
      (m) => (file(m, 1).to = 'docs/../../notes.md'),
      'files[1].to',
      'no ".." segment',
    ],
    [
      'a target path with a backslash',
      (m) => (file(m, 1).to = 'docs\\notes.md'),
      'files[1].to',
      'forward slashes',
    ],
    [
      'a target name with a long s, which macOS reads as settings.json',
      (m) => (file(m, 1).to = '.claude/\u017Fettings.json'),
      'files[1].to',
      'ASCII letters, digits',
    ],
    [
      'a target folder name that ends in a dot',
      (m) => (file(m, 1).to = '.git./hooks/pre-commit'),
      'files[1].to',
      'no name that ends in a dot or a space',
    ],
    [
      'a target name that ends in a space',
      (m) => (file(m, 1).to = 'docs/notes.md '),
      'files[1].to',
      'no name that ends in a dot or a space',
    ],
    [
      'a template path with ..',
      (m) => (file(m, 1).from = '../base/files/x.md'),
      'files[1].from',
      'no ".." segment',
    ],
    ['an unknown strategy', (m) => (file(m, 1).strategy = 'merge'), 'files[1].strategy', '"create-only"'],
    [
      'a plugin target for an owned file',
      (m) => (file(m, 0).target = 'plugin'),
      'files[0].target',
      'scripts/plugin/ (ADR-0016)',
    ],
    [
      'a plugin target for a create-only file',
      (m) => (file(m, 1).target = 'plugin'),
      'files[1].target',
      'ADR-0016',
    ],
    [
      'an owned file without a template',
      (m) => delete file(m, 0).from,
      'files[0].from',
      'add it as a string',
    ],
    ['a template for a blocks file', (m) => (file(m, 2).from = 'agents.md'), 'files[2].from', 'remove from'],
    ['a json file other than settings', (m) => (file(m, 4).to = 'x.json'), 'files[4].to', '.mcp.json'],
    [
      'a malformed permission rule',
      (m) => (m.permissions = { deny: ['rm -rf'] }),
      'permissions.deny[0]',
      'Bash(',
    ],
    [
      'an option default of the wrong type',
      (m) => (option(m, 'blockNoVerify').default = 'no'),
      'options.blockNoVerify.default',
      'a boolean',
    ],
    [
      'an unknown option type',
      (m) => (option(m, 'blockNoVerify').type = 'integer'),
      'options.blockNoVerify.type',
      '"command-list"',
    ],
    [
      'a number option with a string default',
      (m) => (option(m, 'timeout').default = '300'),
      'options.timeout.default',
      'a number',
    ],
    [
      'a command-list default with an empty command',
      (m) => (option(m, 'commands').default = [['node', 'x.mjs'], []]),
      'options.commands.default[1]',
      'list at least 1 entry',
    ],
    [
      'a command-list default of strings',
      (m) => (option(m, 'commands').default = ['node']),
      'options.commands.default[0]',
      'a list',
    ],
    [
      'an option name that is not camelCase',
      (m) => (m.options = { 'Block-It': {} }),
      'options.Block-It',
      'camelCase',
    ],
    ['a gitignore comment line', (m) => (m.gitignore = ['# local files']), 'gitignore[0]', 'not a comment'],
    ['a gitignore negation', (m) => (m.gitignore = ['!.env']), 'gitignore[0]', 'a ! negation'],
    [
      'a gitignore line with a tab',
      (m) => (m.gitignore = ['local\tfiles/']),
      'gitignore[0]',
      'one ignore pattern',
    ],
    ['an empty when stack list', (m) => (m.when = { stack: [] }), 'when.stack', 'list at least 1 entry'],
    ['a when stack that is not supported', (m) => (m.when = { stack: ['go'] }), 'when.stack[0]', '"python"'],
    ['an empty when tools list', (m) => (m.when = { tools: [] }), 'when.tools', 'list at least 1 entry'],
    [
      'a when tool that detection does not know',
      (m) => (m.when = { tools: ['prettier', 'rustfmt'] }),
      'when.tools[1]',
      '"biome"',
    ],
    [
      'a demo tape that is not an id',
      (m) => (m.demo = { tape: 'Init Tape', section: 'S' }),
      'demo.tape',
      'kebab-case',
    ],
    ['an absolute retired path', (m) => (m.retired = ['/etc/x.md']), 'retired[0]', 'use a relative path'],
    [
      'a retired path of names that are not portable',
      (m) => (m.retired = ['docs/ſ.md']),
      'retired[0]',
      'ASCII',
    ],
  ])('rejects %s', (_name, change, location, fix) => {
    const error = load(change);
    expect(error.file).toBe('modules/rich/module.json');
    expect(error.location).toBe(location);
    expect(error.message).toContain(`modules/rich/module.json: ${location}: `);
    expect(error.hint).toContain(fix);
  });

  it('says that a missing literal field is required', () => {
    expect(load((m) => delete m.schemaVersion).message).toContain('schemaVersion: is required');
  });

  it('names the offending path and value in the problem', () => {
    expect(load((m) => (file(m, 1).to = '/etc/notes.md')).message).toContain('files[1].to: is absolute');
    expect(load((m) => (hook(m, 0).event = 'Notification')).message).toContain(
      '"Notification" is not allowed',
    );
  });

  it('is an ArchkeeperError whose message ends with the fix on a Try line', () => {
    const error = load((m) => (m.extra = 1));
    expect(error).toBeInstanceOf(ArchkeeperError);
    expect(error.name).toBe('ManifestError');
    expect(error.message).toBe(
      'modules/rich/module.json: extra: is not a known key\n' +
        'Try: remove it, or check its spelling against schema/module.schema.json',
    );
  });
});
