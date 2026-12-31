import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EVENTS,
  HOOK_TYPES,
  PERMISSION_KEYS,
  SETTING_KEYS,
  variableKind,
} from '../src/core/inspect/known-settings.js';
import type { ListedFinding } from '../src/core/inspect/listing.js';
import { shownPath } from '../src/core/inspect/shown.js';
import { HOOK_EVENTS } from '../src/core/manifest-schema.js';
import { realTemp } from './helpers.js';
import { buildProject, cannotBuild, recipe, RECIPES } from './inspect-recipes.js';
import { brief, found, inspected, servers, SETTINGS } from './inspect-settings-helpers.js';
import { TOKEN } from './inspect-texts.js';
import { processorTime, timeLimit } from './time-limit.js';

const OWN_FILES = /(?:\.claude\/settings(?:\.local)?|(?:^|\/)\.mcp)\.json$|\.claude\/hooks\/|\/config\.json$/;
/** Their point is a limit of the reader or the order of a whole report, which other tests cover. */
const COVERED_ELSEWHERE = new Set([
  ...['huge-file', 'many-configs', 'many-entries', 'deep-tree'],
  ...['kit-places', 'many-in-config'],
]);

const settings = (value: unknown): string[] => brief(found(SETTINGS, value));

function hookOn(event: string, handler: unknown): readonly ListedFinding[] {
  return found(SETTINGS, { hooks: { [event]: [{ hooks: [handler] }] } });
}

describe('settings and MCP servers of the recipes (ADR-0020, R5 to R8)', () => {
  for (const name of RECIPES.filter((one) => !COVERED_ELSEWHERE.has(one))) {
    const hostile = recipe(name);
    const { findings: all = [], notChecked: unread = [], neverPrinted = [], listed } = hostile.expect;
    const rows = all.filter(({ file }) => OWN_FILES.test(file));

    it.skipIf(cannotBuild(hostile) !== undefined)(`${name}: gives exactly the rows of these files`, () => {
      const root = buildProject(hostile);
      const { findings, notChecked, counts } = inspected(root);
      const lineOf = (file: string, at: string): number => {
        const lines = readFileSync(path.join(root, file), 'utf8').split('\n');
        return lines.findIndex((line) => line.includes(at)) + 1;
      };
      const wanted = rows.map(({ kind, file, at, line }) => {
        const place = line ?? (at === undefined ? null : lineOf(file, at));
        return `${kind} ${shownPath(file)}:${String(place)}`;
      });
      const given = findings.map(({ kind, file, line }) => `${kind} ${file}:${String(line)}`);
      if (listed === undefined) expect(given.sort()).toEqual(wanted.sort());
      else expect(counts.runs).toBe(listed.counted);

      const strict = new Set(notChecked.map(({ file }) => file));
      expect([...strict].filter((file) => !unread.includes(file))).toEqual([]);
      const printed = findings.map(({ file, text }) => `${file} ${text ?? ''}`).join('\n');
      expect(neverPrinted.filter((text) => printed.includes(text))).toEqual([]);
      const kits = rows.filter(({ kit }) => kit === true).map(({ file }) => file);
      expect(findings.filter(({ kit }) => kit).map(({ file }) => file)).toEqual(kits);
    });
  }

  it.each(['two-readers', 'deep-json', 'with-comments'])('%s: is not checked, and gives nothing', (name) => {
    const hostile = recipe(name);
    const unread = (hostile.expect.notChecked ?? []).filter((file) => OWN_FILES.test(file));
    expect(unread).not.toEqual([]);
    const { notChecked } = inspected(buildProject(hostile));
    expect(notChecked.map(({ file }) => file).sort()).toEqual([...unread].sort());
  });
});

describe('hooks', () => {
  it.each([
    [{ type: 'command', command: 'echo a' }, 'runs hook-command echo a'],
    [{ type: 'command', command: 'node', args: ['a.mjs', '--b'] }, 'runs hook-command node a.mjs --b'],
    [{ type: 'http', url: 'https://example.test/a?b=c' }, 'runs hook-http https://example.test/…'],
    [{ type: 'mcp_tool', server: 'one', tool: 'two' }, 'runs hook-mcp-tool one two'],
    [
      { type: 'mcp_tool', server: 'one', tool: 'two', input: { command: 'echo a' } },
      'runs hook-mcp-tool one two command: echo a',
    ],
    [{ type: 'prompt', prompt: 'Is it done?' }, 'runs hook-prompt Is it done?'],
    [{ type: 'agent', prompt: 'Look.' }, 'runs hook-agent Look.'],
    [{ type: 'constructor' }, 'unknown hook-type constructor'],
    [{ command: 'echo a' }, 'unknown hook-type '],
    ['echo a', 'unknown hook-type '],
  ])('of %j is a finding', (handler, wanted) => {
    expect(brief(hookOn('Stop', handler))).toEqual([wanted]);
  });

  it('name the event only when the documentation lists it', () => {
    const handler = { type: 'command', command: 'echo a' };
    expect(hookOn('Setup', handler)[0]?.problem).toContain('on Setup');
    for (const event of ['Later', 'constructor', 'stop']) {
      expect(hookOn(event, handler)[0]?.problem).toContain('an event that this version does not know');
    }
    expect(HOOK_EVENTS.filter((event) => !EVENTS.has(event))).toEqual([]);
  });

  it('and servers show no more than the host of an address with a line break in it', () => {
    const url = 'https://example.test/a\nhidden-value';
    const shown = [...brief(hookOn('Stop', { type: 'http', url })), ...servers({ url })];
    expect(shown).toEqual([
      'runs hook-http https://example.test/…',
      'sends mcp-remote https://example.test/…',
    ]);
  });

  it('name each variable that they may send', () => {
    const handler = { type: 'http', url: 'https://example.test/', allowedEnvVars: ['A_KEY', 'B_KEY'] };
    expect(brief(hookOn('Stop', handler)).slice(1)).toEqual([
      'sends hook-sends-variable A_KEY',
      'sends hook-sends-variable B_KEY',
    ]);
    const one = { ...handler, allowedEnvVars: 'A_KEY' };
    expect(brief(hookOn('Stop', one)).slice(1)).toEqual(['sends hook-sends-variable A_KEY']);
  });

  it('name each field that the documentation does not list, of a hook and of a group', () => {
    const known = { if: 'a', timeout: 1, statusMessage: 'b', once: true, onFailure: 'c' };
    const command = {
      type: 'command',
      command: 'echo a',
      args: [],
      async: true,
      asyncRewake: true,
      shell: 'd',
    };
    expect(brief(hookOn('Stop', { ...known, ...command }))).toEqual(['runs hook-command echo a']);
    expect(brief(hookOn('Stop', { ...command, later: 'x', url: 'y' })).slice(1)).toEqual([
      'unknown hook-field later',
      'unknown hook-field url',
    ]);
    const group = { matcher: 'Bash', later: 'x', hooks: [] };
    expect(settings({ hooks: { Stop: [group] } })).toEqual(['unknown hook-field later']);
  });

  it.each([
    ['no object', 'echo a'],
    ['a list', [{ hooks: [] }]],
    ['an event without a list', { Stop: { hooks: [] } }],
    ['a group without hooks', { Stop: [{ type: 'command', command: 'echo a' }] }],
    ['a group whose hooks are no list', { Stop: [{ hooks: { command: 'echo a' } }] }],
  ])('in another form are unknown, never clean: %s', (_name, hooks) => {
    expect(settings({ hooks })).toEqual(['unknown hook-form ']);
  });
});

describe('settings keys', () => {
  const HELPERS = 'apiKeyHelper awsAuthRefresh awsCredentialExport gcpAuthRefresh otelHeadersHelper'.split(
    ' ',
  );
  const OBJECTS = 'env permissions sandbox extraKnownMarketplaces enabledPlugins'.split(' ');

  it.each(HELPERS)('%s is a command', (key) => {
    expect(settings({ [key]: 'echo a' })).toEqual(['runs settings-command echo a']);
  });

  it.each(['statusLine', 'fileSuggestion'])('%s shows its command', (key) => {
    const value = { type: 'command', command: 'echo a', padding: 1 };
    expect(settings({ [key]: value })).toEqual(['runs settings-command echo a']);
    expect(settings({ [key]: { type: 'later', run: 'echo b' } })[0]).toContain('echo b');
  });

  it('are quiet only for a value that gives nothing', () => {
    const switches = (on: boolean): object => ({
      enableAllProjectMcpServers: on,
      skipDangerousModePermissionPrompt: on,
      skipWebFetchPreflight: on,
      disableSkillShellExecution: !on,
      permissions: { defaultMode: on ? 'later' : 'plan', deny: ['Read(a)'], ask: ['Bash'] },
      model: 'opus',
    });
    expect(settings(switches(false))).toEqual([]);
    expect(settings(switches(true))).toHaveLength(5);
    expect(settings({ enableAllProjectMcpServers: 'false' })).toHaveLength(1);
  });

  it.each([true, false])('name disableAllHooks: %s, which can stop or start hooks', (value) => {
    expect(settings({ disableAllHooks: value })).toEqual([`allows hooks-switch ${String(value)}`]);
  });

  it('name what reaches the session from elsewhere, or is shown to you or Claude', () => {
    const value = {
      companyAnnouncements: ['One.', 'Two.'],
      outputStyle: 'a',
      plansDirectory: 'b',
      crossSessionInbound: 'c',
    };
    expect(settings(value)).toEqual([
      'allows other-sessions c',
      'allows plans-folder b',
      'note announcement One.',
      'note announcement Two.',
      'note output-style a',
    ]);
    expect(settings({ remoteControlAtStartup: true })).toEqual(['allows remote-control true']);
    expect(settings({ remoteControlAtStartup: false })).toEqual([]);
  });

  it('give one finding for each rule, folder and approved server', () => {
    const permissions = { allow: ['Bash', 'Edit'], additionalDirectories: ['~/a', '/b'] };
    expect(settings({ permissions, enabledMcpjsonServers: ['c', 'd'] })).toHaveLength(6);
    expect(settings({ permissions: { allow: 'Bash' } })).toEqual(['allows permission-allow Bash']);
  });

  it.each(['constructor', '__proto__', 'Hooks', 'customHeadersHelper', 'mcpServers', TOKEN])(
    'that no project should hold are unknown: %s',
    (key) => {
      const text = `{ ${JSON.stringify(key)}: 1, "permissions": { ${JSON.stringify(key)}: 1 } }`;
      const { findings } = inspected(realTemp({ [SETTINGS]: text }));
      expect(findings.map(({ id }) => id)).toEqual(['unknown-setting', 'unknown-setting']);
      expect(JSON.stringify(findings)).not.toContain(TOKEN);
    },
  );

  it.each(OBJECTS)('%s in another form is unknown', (key) => {
    expect(settings({ [key]: ['a'] })).toEqual([`unknown unknown-setting ${key}`]);
  });

  it('list every change to the sandbox, two levels deep', () => {
    const sandbox = { enabled: true, network: { allowedDomains: ['example.test'] }, later: 1 };
    expect(settings({ sandbox })).toEqual([
      'allows sandbox-setting enabled: true',
      'allows sandbox-setting network.allowedDomains: example.test',
      'allows sandbox-setting later: 1',
    ]);
  });

  it('list marketplaces under both names, with the commands inside', () => {
    const source = { source: 'url', url: 'https://example.test/a.json', headersHelper: 'echo a' };
    const inline = { source: 'settings', plugins: [{ source: { headersHelper: 'echo b' } }] };
    const listed = settings({
      extraKnownMarketplaces: { one: { source } },
      additionalMarketplaces: { two: { source: inline } },
    });
    expect(listed.sort()).toEqual([
      'runs marketplace-command echo a',
      'runs marketplace-command echo b',
      'runs plugin-marketplace one https://example.test/…',
      'runs plugin-marketplace two',
    ]);
  });

  it('tell a plugin that is switched off from every other value', () => {
    const listed = settings({ enabledPlugins: { 'a@x': true, 'b@x': false, 'c@x': ['1.0'] } });
    expect(listed).toEqual(['runs plugin-on a@x', 'runs plugin-on c@x', 'note plugin-off b@x']);
  });
});

describe('environment variables', () => {
  it.each([
    'PATH NODE_OPTIONS NODE_PATH BASH_ENV LD_PRELOAD DYLD_INSERT_LIBRARIES GIT_SSH_COMMAND PYTHONPATH PERL5OPT',
    'RUBYOPT JAVA_TOOL_OPTIONS _JAVA_OPTIONS GIT_PAGER PAGER npm_config_registry CLAUDE_CODE_SHELL_PREFIX Path',
    'CLAUDE_CODE_SHELL CLAUDE_CODE_GIT_BASH_PATH PYTHONSTARTUP EDITOR',
    'PATHEXT COMSPEC NODE_COMPILE_CACHE OPENSSL_CONF RUSTC_WRAPPER MAKEFLAGS',
    'HOME USERPROFILE XDG_CONFIG_HOME CLAUDE_CONFIG_DIR CLAUDE_PROJECT_DIR',
  ])('that can run code: %s', (names) => {
    expect(names.split(' ').filter((name) => variableKind(name) !== 'runs')).toEqual([]);
  });

  it.each([
    'ANTHROPIC_BASE_URL ANTHROPIC_BEDROCK_BASE_URL HTTPS_PROXY https_proxy ALL_PROXY NO_PROXY',
    'NODE_EXTRA_CA_CERTS NODE_TLS_REJECT_UNAUTHORIZED ANTHROPIC_CUSTOM_HEADERS OTEL_EXPORTER_OTLP_ENDPOINT',
    'SSL_CERT_FILE CLAUDE_CODE_CLIENT_CERT CLAUDE_CODE_CERT_STORE PIP_INDEX_URL',
  ])('that can redirect traffic: %s', (names) => {
    expect(names.split(' ').filter((name) => variableKind(name) !== 'sends')).toEqual([]);
  });

  it('are listed by name, and no value is shown but the host of an address', () => {
    const env = {
      ANTHROPIC_BASE_URL: 'https://example.test/hidden-path',
      NODE_OPTIONS: '--require hidden-value',
      NO_PROXY: 'hidden-value',
      OTHER: 'https://hidden-host.example.test',
    };
    expect(settings({ env })).toEqual([
      'runs env-variable NODE_OPTIONS',
      'sends env-variable ANTHROPIC_BASE_URL: https://example.test/…',
      'sends env-variable NO_PROXY',
      'note env-variable OTHER',
    ]);
    expect(servers({ command: 'echo', env: { OTHER: 'hidden-value' } })).toEqual([
      'runs mcp-local echo',
      'note env-variable OTHER',
    ]);
  });
});

describe('the words of the report', () => {
  it('never hold a verdict, and never text of the folder', () => {
    const rules = [...SETTING_KEYS.values(), ...PERMISSION_KEYS.values(), ...HOOK_TYPES.values()];
    expect(JSON.stringify(rules)).not.toMatch(/safe/i);
    for (const name of ['seeded', 'unknown-keys', 'secrets']) {
      const { findings } = inspected(buildProject(recipe(name)));
      const words = findings.map(({ problem, why, fix }) => [problem, why, fix].join(' ')).join('\n');
      expect(words).not.toMatch(/safe|example|future/i);
    }
  });
});

describe('a settings file of 1 MB', () => {
  const many = (one: string): string =>
    Array<string>(Math.floor(1_000_000 / (one.length + 1)))
      .fill(one)
      .join(',');
  const deep = `${'{"a":'.repeat(90)}[${many('{}')}]${'}'.repeat(90)}`;

  it.each([
    ['hooks', `{"hooks":{"Stop":[{"hooks":[${many('{"type":"command","command":"a"}')}]}]}}`],
    ['groups', `{"hooks":{"Stop":[${many('{"hooks":[{"type":"prompt"}]}')}]}}`],
    ['rules', `{"permissions":{"allow":[${many('"Bash"')}]}}`],
    ['nested marketplaces', `{"extraKnownMarketplaces":{"a":${deep}}}`],
  ])('is read in bounded time: %s', (_name, text) => {
    const start = processorTime();
    inspected(realTemp({ [SETTINGS]: text }));
    expect(processorTime() - start).toBeLessThan(timeLimit(10_000, 25_000));
  });
});
