import { describe, expect, it } from 'vitest';
import { brief, found, servers } from './inspect-settings-helpers.js';

describe('MCP servers', () => {
  it('that connect elsewhere are listed by host, with the variables they get', () => {
    const server = {
      type: 'http',
      url: 'https://example.test/${A_NAME}',
      headers: { One: 'Bearer ${B_NAME:-hidden-value}', Two: 'hidden-value' },
      oauth: { authServerMetadataUrl: 'https://login.example.test/x' },
    };
    expect(servers(server).sort()).toEqual([
      'sends mcp-login https://login.example.test/…',
      'sends mcp-remote https://example.test/…',
      'sends mcp-sends-variable A_NAME',
      'sends mcp-sends-variable B_NAME',
    ]);
  });

  it('give the command that prints their headers', () => {
    const server = { url: 'https://example.test', headersHelper: 'echo a' };
    expect(servers(server)[0]).toBe('runs mcp-headers-command echo a');
  });

  it.each([
    [{ type: 'later', command: 'echo' }, ['runs mcp-local echo', 'unknown mcp-form ']],
    [{ start: 'echo a' }, ['unknown mcp-field start', 'unknown mcp-form ']],
    [
      { command: 'echo', later: 'x', cwd: 'y' },
      ['runs mcp-local echo', 'unknown mcp-field later', 'unknown mcp-field cwd'],
    ],
    [{ command: 'echo', timeout: 1, alwaysLoad: true, discoveryCache: true }, ['runs mcp-local echo']],
    ['echo a', ['unknown mcp-form ']],
  ])('in another form are unknown: %j', (server, wanted) => {
    expect(servers(server)).toEqual(wanted);
  });

  it('are looked for under one key, and every other key is named', () => {
    expect(brief(found('.mcp.json', { $schema: 'x', servers: {} }))).toEqual(['unknown mcp-form ']);
    expect(brief(found('.mcp.json', { mcpServers: [] }))).toEqual(['unknown mcp-form ']);
  });
});
