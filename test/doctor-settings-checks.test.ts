import { describe, expect, it } from 'vitest';
import { doctorView } from '../src/cli/doctor-view.js';
import { BRAND } from '../src/core/brand.js';
import type { Found } from '../src/core/doctor/install.js';
import { lengthFindings, mcpFindings, settingsFindings } from '../src/core/doctor/settings-checks.js';
import { hookArgument } from '../src/core/render-json.js';
import { realTemp } from './helpers.js';
import { processorTime, timeLimit } from './time-limit.js';

const SETTINGS = '.claude/settings.json';
const SCRIPT = `${BRAND.hookDir}/guard-bash.mjs`;

function rows(found: readonly Found[]): string[] {
  return found.map(({ id, severity, line, problem }) => `${id} ${severity} ${String(line)} ${problem}`);
}

function ofSettings(text: string): string[] {
  const view = doctorView(realTemp({ [SETTINGS]: text }), realTemp());
  return rows(settingsFindings(view, BRAND.hookDir));
}

function ofServers(text: string): string[] {
  return rows(mcpFindings(doctorView(realTemp({ '.mcp.json': text }), realTemp())));
}

function settingsWith(event: string, handler: object): string {
  return JSON.stringify({ hooks: { [event]: [{ hooks: [{ type: 'command', ...handler }] }] } }, null, 1);
}

describe('INS-11: project settings', () => {
  it('reports autoMode and permissions.defaultMode at their lines', () => {
    const found = ofSettings(
      '\ufeff{\r\n  // ours\r\n  "autoMode": {},\r\n  "permissions": {\r\n    "defaultMode": "hunter2"\r\n  },\r\n}\r\n',
    );
    expect(found).toEqual([
      expect.stringMatching(/^INS-11 warn 3 this sets autoMode/),
      expect.stringMatching(/^INS-11 warn 5 this sets permissions\.defaultMode/),
    ]);
    expect(found.join()).not.toContain('hunter2');
  });

  it('reports once, and if where Claude Code does not read it', () => {
    const handler = { command: 'node', args: ['a.mjs'], if: 'Bash(git *)' };
    expect(ofSettings(settingsWith('PreToolUse', handler))).toEqual([]);
    expect(ofSettings(settingsWith('PermissionRequest', handler))).toEqual([]);
    expect(ofSettings(settingsWith('Stop', { ...handler, once: true }))).toEqual([
      expect.stringMatching(/^INS-11 warn \d+ this hook sets once/),
      expect.stringMatching(/^INS-11 warn \d+ this hook sets if/),
    ]);
  });

  it('says nothing of a once that is false', () => {
    expect(ofSettings(settingsWith('Stop', { command: 'make', once: false }))).toEqual([]);
  });

  it('gives each of 40,000 hooks its line in one pass over the file', () => {
    const handlers = Array.from({ length: 40_000 }, () => '{"command":"x","once":true}');
    const start = processorTime();
    const found = ofSettings(`{"hooks":{"Stop":[{"hooks":[\n${handlers.join(',\n')}\n]}]}}`);
    expect(processorTime() - start).toBeLessThan(timeLimit(2_000));
    expect(found).toHaveLength(40_000);
    expect(found.at(-1)).toMatch(/^INS-11 warn 40001 /);
  });

  it('reports a kit hook run through a shell, and no hook of the user’s', () => {
    const shell = { command: `node "$CLAUDE_PROJECT_DIR/${SCRIPT}"` };
    expect(ofSettings(settingsWith('PreToolUse', shell))).toEqual([
      expect.stringMatching(/^INS-11 warn \d+ this runs a hook of ours through a shell/),
    ]);
    expect(ofSettings(settingsWith('PreToolUse', { command: 'make lint' }))).toEqual([]);
    const exec = { command: 'node', args: [hookArgument(SCRIPT)] };
    expect(ofSettings(settingsWith('PreToolUse', exec))).toEqual([]);
  });

  it('leaves alone a model, a missing $schema and shapes that are not hooks', () => {
    expect(
      ofSettings('{ "model": "opus", "hooks": { "Stop": [1, null, { "hooks": {} }], "X": 3 } }'),
    ).toEqual([]);
    expect(ofSettings('{ "hooks": [], "permissions": [] }')).toEqual([]);
  });

  it('says that it could not check settings that hold no object', () => {
    for (const text of ['', '[]', 'hunter2', '['.repeat(100_000)]) {
      expect(ofSettings(text)).toEqual([expect.stringMatching(/^INS-11 warn null check could not read/)]);
    }
    expect(rows(settingsFindings(doctorView(realTemp(), realTemp()), BRAND.hookDir))).toEqual([]);
  });
});

describe('INS-12: MCP servers', () => {
  it('is an error for a url without a type, and information for a program', () => {
    const text = JSON.stringify(
      {
        mcpServers: {
          hunter2: { url: 'https://hunter2.example' },
          local: { command: 'npx' },
          docs: { type: 'http', url: 'https://example.com' },
          odd: 3,
        },
      },
      null,
      1,
    );
    const found = ofServers(text);
    expect(found).toEqual([
      expect.stringMatching(/^INS-12 error 3 /),
      expect.stringMatching(/^INS-12 info 6 /),
    ]);
    expect(found.join()).not.toContain('hunter2');
  });

  it('says that it could not check a file that is no JSON object', () => {
    expect(ofServers('nope')).toEqual([expect.stringMatching(/^INS-12 info null /)]);
    expect(ofServers('{}')).toEqual([]);
  });
});

describe('INS-13: the length of CLAUDE.md', () => {
  const ofLines = (lines: number, before = ''): string[] => {
    const files = { 'CLAUDE.md': before + 'A line.\n'.repeat(lines) };
    return rows(lengthFindings(doctorView(realTemp(files), realTemp())));
  };

  it('warns above 100 lines, and leaves 200 and more to MEM-12', () => {
    expect(ofLines(100)).toEqual([]);
    expect(ofLines(101)).toEqual([expect.stringMatching(/^INS-13 warn null this file loads 101 lines/)]);
    expect(ofLines(199)).toHaveLength(1);
    expect(ofLines(200)).toEqual([]);
  });

  it('counts no comment that Claude Code leaves out', () => {
    expect(ofLines(100, '<!-- one\ntwo -->\n')).toEqual([]);
  });
});
