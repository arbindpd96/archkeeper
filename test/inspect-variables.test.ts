import { describe, expect, it } from 'vitest';
import { variableKind } from '../src/core/inspect/known-settings.js';
import { brief, found, servers, SETTINGS } from './inspect-settings-helpers.js';

const settings = (value: unknown): string[] => brief(found(SETTINGS, value));

describe('environment variables', () => {
  it.each([
    'PATH NODE_OPTIONS NODE_PATH BASH_ENV LD_PRELOAD DYLD_INSERT_LIBRARIES GIT_SSH_COMMAND PYTHONPATH PERL5OPT',
    'RUBYOPT JAVA_TOOL_OPTIONS _JAVA_OPTIONS GIT_PAGER PAGER npm_config_registry CLAUDE_CODE_SHELL_PREFIX Path',
    'CLAUDE_CODE_SHELL CLAUDE_CODE_GIT_BASH_PATH PYTHONSTARTUP EDITOR',
    'PATHEXT COMSPEC NODE_COMPILE_CACHE OPENSSL_CONF RUSTC_WRAPPER MAKEFLAGS',
    'HOME USERPROFILE XDG_CONFIG_HOME CLAUDE_CONFIG_DIR CLAUDE_PROJECT_DIR',
    'CLAUDE_ENV_FILE CLAUDE_CODE_PLUGIN_SEED_DIR CLAUDE_CODE_PLUGIN_CACHE_DIR BUN_OPTIONS',
    'CLAUDE_CODE_PLUGIN_DIRS CLAUDE_CODE_PROCESS_WRAPPER',
    'AWS_CONFIG_FILE AWS_SHARED_CREDENTIALS_FILE GOOGLE_EXTERNAL_ACCOUNT_ALLOW_EXECUTABLES',
  ])('that can run code: %s', (names) => {
    expect(names.split(' ').filter((name) => variableKind(name) !== 'runs')).toEqual([]);
  });

  it.each([
    'ANTHROPIC_BASE_URL ANTHROPIC_BEDROCK_BASE_URL HTTPS_PROXY https_proxy ALL_PROXY NO_PROXY',
    'NODE_EXTRA_CA_CERTS NODE_TLS_REJECT_UNAUTHORIZED ANTHROPIC_CUSTOM_HEADERS OTEL_EXPORTER_OTLP_ENDPOINT',
    'SSL_CERT_FILE CLAUDE_CODE_CLIENT_CERT CLAUDE_CODE_CERT_STORE PIP_INDEX_URL',
    'ANTHROPIC_UNIX_SOCKET ANTHROPIC_FOUNDRY_RESOURCE CLAUDE_CODE_IDE_HOST_OVERRIDE GH_HOST GCE_METADATA_HOST',
    'CLAUDE_CODE_GOOGLE_CREDENTIAL_HOSTS OTEL_EXPORTER_OTLP_CERTIFICATE CLAUDE_CODE_USE_BEDROCK',
    'CLAUDE_CODE_USE_VERTEX CLAUDE_CODE_USE_FOUNDRY CLAUDE_CODE_USE_MANTLE CLAUDE_CODE_USE_ANTHROPIC_AWS',
    'CLAUDE_CODE_USE_GATEWAY',
    'AWS_ENDPOINT_URL AWS_ENDPOINT_URL_BEDROCK_RUNTIME AWS_ENDPOINT_URL_STS GCE_METADATA_IP',
  ])('that can redirect traffic: %s', (names) => {
    expect(names.split(' ').filter((name) => variableKind(name) !== 'sends')).toEqual([]);
  });

  it.each([
    'ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN ANTHROPIC_FOUNDRY_API_KEY ANTHROPIC_FOUNDRY_AUTH_TOKEN',
    'ANTHROPIC_AWS_API_KEY CLAUDE_CODE_OAUTH_TOKEN CLAUDE_CODE_OAUTH_REFRESH_TOKEN AWS_BEARER_TOKEN_BEDROCK',
    'AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN GOOGLE_APPLICATION_CREDENTIALS',
    'ANTHROPIC_IDENTITY_TOKEN ANTHROPIC_IDENTITY_TOKEN_FILE ANTHROPIC_PROFILE ANTHROPIC_CONFIG_DIR',
    'ANTHROPIC_FEDERATION_RULE_ID ANTHROPIC_ORGANIZATION_ID ANTHROPIC_WORKSPACE_ID ANTHROPIC_AWS_WORKSPACE_ID',
    'ANTHROPIC_VERTEX_PROJECT_ID ANTHROPIC_GOOGLE_CLOUD_PROJECT AWS_PROFILE AWS_ROLE_ARN',
    'AWS_WEB_IDENTITY_TOKEN_FILE AWS_CONTAINER_CREDENTIALS_FULL_URI AWS_CONTAINER_CREDENTIALS_RELATIVE_URI',
    'AZURE_CLIENT_ID AZURE_TENANT_ID AZURE_CLIENT_SECRET AZURE_FEDERATED_TOKEN_FILE',
    'AZURE_POD_IDENTITY_AUTHORITY_HOST GOOGLE_CLOUD_PROJECT GCLOUD_PROJECT CLOUDSDK_CONFIG',
  ])('that can name the account the conversation goes through: %s', (names) => {
    const env = Object.fromEntries(names.split(' ').map((name) => [name, 'hidden-value']));
    const wanted = names.split(' ').map((name) => `sends env-variable ${name}`);
    expect(settings({ env }).sort()).toEqual(wanted.sort());
  });

  it.each([
    'ANTHROPIC_MODEL ANTHROPIC_DEFAULT_OPUS_MODEL_NAME ANTHROPIC_BETAS ANTHROPIC_LOG ANTHROPIC_BEDROCK_SERVICE_TIER',
    'AWS_REGION AWS_MAX_ATTEMPTS CLAUDE_CODE_SESSION_ID CLAUDE_CODE_MAX_OUTPUT_TOKENS MAX_THINKING_TOKENS',
  ])('of the same families that do neither are only named: %s', (names) => {
    expect(names.split(' ').filter((name) => variableKind(name) !== 'note')).toEqual([]);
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
