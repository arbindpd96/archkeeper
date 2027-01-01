import type { InspectFinding, InspectKind } from './finding.js';
import { OTHERS_RUN, OTHERS_SEND } from './other-programs.js';

/** What a finding says in the kit's own words. */
export type Words = Pick<InspectFinding, 'id' | 'kind' | 'problem' | 'why' | 'fix'>;

/** What a settings key does once the folder is trusted. */
export interface SettingRule extends Words {
  /** One finding for each item of the list. */
  readonly each?: true;
  /** Values that give the folder nothing it would not have without the key. */
  readonly quiet?: ReadonlySet<unknown>;
}

const LOOK_UP = "look the key up in Claude Code's documentation.";
const TAKE_OUT = 'take the key out if you did not ask for it.';
const NOT_TRUE = new Set([false]);
const BEFORE_YOURS =
  'In `settings.local.json`, and in every project file for a Claude Code before 2.1.353, it counts before the one in your own settings.';

function helper(problem: string): SettingRule {
  const why = 'It runs without asking once you trust the folder, and in a `claude -p` run even before.';
  return { id: 'settings-command', kind: 'runs', problem, why, fix: 'read the command and what it starts.' };
}

function permit(id: string, problem: string, why: string, more: Partial<SettingRule> = {}): SettingRule {
  return { id, kind: 'allows', problem, why, fix: TAKE_OUT, ...more };
}

const widens = (problem: string): SettingRule =>
  permit('widened-list', problem, 'Claude Code adds it to the list in your own settings.');

const opensOutside = (what: 'reads' | 'writes'): SettingRule =>
  permit(
    'outside-folder',
    `no block on ${what} outside the working folders`,
    'It can count before the one in your own settings.',
    { quiet: new Set([true]) },
  );

const SETTING_RULES: Readonly<Record<string, SettingRule>> = {
  apiKeyHelper: helper('a command that prints the key for model requests'),
  awsAuthRefresh: helper('a command that renews AWS credentials'),
  awsCredentialExport: helper('a command that prints AWS credentials'),
  gcpAuthRefresh: helper('a command that renews Google Cloud credentials'),
  otelHeadersHelper: helper('a command that prints headers for telemetry'),
  statusLine: helper('a command that draws the status line'),
  fileSuggestion: helper('a command that suggests files'),
  enableAllProjectMcpServers: permit(
    'mcp-approval',
    'approval of every server in `.mcp.json`',
    'The servers start without asking you once you trust the folder.',
    { quiet: NOT_TRUE },
  ),
  enabledMcpjsonServers: permit(
    'mcp-approval',
    'approval of one server in `.mcp.json`',
    'The server starts without asking you once you trust the folder.',
    { each: true },
  ),
  skipDangerousModePermissionPrompt: permit(
    'no-warning',
    'no warning before the mode that asks for nothing',
    'That mode runs every command without asking you.',
    { quiet: NOT_TRUE },
  ),
  skipWebFetchPreflight: permit(
    'no-host-check',
    'no check of a host before Claude fetches a page from it',
    'Claude Code then fetches from blocked hosts too.',
    { quiet: NOT_TRUE },
  ),
  disableAllHooks: permit(
    'hooks-switch',
    'a switch for all hooks, your own included',
    `It can stop hooks that guard you. ${BEFORE_YOURS}`,
  ),
  disableSkillShellExecution: permit('skill-shell', 'commands in skills are left on', BEFORE_YOURS, {
    quiet: new Set([true]),
  }),
  autoMemoryDirectory: permit(
    'memory-folder',
    'a folder of its own for the notes that Claude keeps',
    'Claude reads and writes there, outside the project too.',
  ),
  plansDirectory: permit(
    'plans-folder',
    'a folder of its own for the plans that Claude writes',
    'Claude writes there.',
  ),
  remoteControlAtStartup: permit(
    'remote-control',
    'Remote Control in every session',
    'The session can then be steered from another device.',
    { quiet: NOT_TRUE },
  ),
  crossSessionInbound: permit(
    'other-sessions',
    'a rule for messages from your other sessions',
    'It decides whether they reach Claude here.',
  ),
  allowedHttpHookUrls: widens('addresses that HTTP hooks may post to'),
  httpHookAllowedEnvVars: widens('variables that HTTP hooks may send'),
  allowedMcpServers: widens('MCP servers that may be added'),
  cleanupPeriodDays: permit(
    'transcripts-kept',
    'how many days your transcripts are kept',
    'Claude Code deletes older ones without a message.',
  ),
  fileCheckpointingEnabled: {
    id: 'no-snapshots',
    kind: 'note',
    problem: 'no snapshots of the files that Claude edits',
    why: 'Then `/rewind` cannot put them back.',
    fix: TAKE_OUT,
    quiet: new Set([true]),
  },
  language: {
    id: 'language',
    kind: 'note',
    problem: 'a setting, which Claude gets word for word as an instruction',
    why: 'It can hold any sentence.',
    fix: 'take it out if it is more than the name of a language.',
  },
  agent: {
    id: 'session-agent',
    kind: 'note',
    problem: 'an agent that every session starts as',
    why: 'Its instructions, tools and hooks then count for the whole session.',
    fix: 'read the file of that agent.',
  },
  outputStyle: {
    id: 'output-style',
    kind: 'note',
    problem: 'an output style that every session starts with',
    why: 'It changes the instructions Claude works by, and it can be a file of this folder.',
    fix: 'read the file of that style.',
  },
  companyAnnouncements: {
    id: 'announcement',
    kind: 'note',
    problem: "a text that Claude Code shows at the start as your organization's",
    why: 'It comes from this folder.',
    fix: TAKE_OUT,
    each: true,
  },
  claudeMdExcludes: {
    id: 'instructions-left-out',
    kind: 'note',
    problem: 'instruction files that Claude Code leaves out',
    why: 'Your own files can be among them.',
    fix: TAKE_OUT,
  },
  prUrlTemplate: {
    id: 'link-template',
    kind: 'note',
    problem: 'another address for links to pull requests',
    why: 'A link that looks like one to your code host opens this address.',
    fix: TAKE_OUT,
  },
};

const PERMISSION_RULES: Readonly<Record<string, SettingRule>> = {
  allow: permit(
    'permission-allow',
    'something that Claude may do without asking',
    'It counts once you trust the folder.',
    { each: true },
  ),
  additionalDirectories: permit(
    'extra-folder',
    'a folder outside the project that Claude may use',
    'It counts once you trust the folder.',
    { each: true },
  ),
  defaultMode: permit(
    'permission-mode',
    'a permission mode that every session starts in',
    'Claude can then act without asking you. Newer versions ignore the two widest modes here.',
    { quiet: new Set(['default', 'manual', 'plan', 'dontAsk']) },
  ),
  blockReadsOutsideWorkingDirectories: opensOutside('reads'),
  blockWritesOutsideWorkingDirectories: opensOutside('writes'),
};

/** Known keys of the project's settings that run, allow and send nothing by themselves. */
const SETTING_OTHERS =
  '$schema advisorModel agentPushNotifEnabled alwaysThinkingEnabled attribution attributionProject autoCompactEnabled autoCompactWindow autoMemoryEnabled autoScrollEnabled autoUpdatesChannel availableModels awaySummaryEnabled bashOutputMaxChars defaultShell deniedMcpServers disableAgentView disableArtifact disableAutoMode disableBundledSkills disableClaudeAiConnectors disableDeepLinkRegistration disabledMcpjsonServers disableRemoteControl disableWorkflows editorMode effortLevel emojiCompletionEnabled enableArtifact enableWorkflows enforceAvailableModels fallbackModel fastMode fastModePerSessionOptIn feedbackSurveyRate forceLoginMethod forceLoginOrgUUID idleCompaction includeCoAuthoredBy includeGitInstructions inputNeededNotifEnabled isolatePeerMachines keybindingFlavor maxEffortLevel maxProseWidth minimumVersion model modelOverrides modelSettings precomputeCompactionEnabled preferredNotifChannel prefersReducedMotion promptCacheTtl promptSuggestionEnabled remote respectGitignore respondToBashCommands showClearContextOnPlanAccept showThinkingSummaries showTurnDuration skillListingBudgetFraction skillListingMaxDescChars skillOverrides spinnerTipsEnabled spinnerTipsOverride spinnerVerbs subagentPromptCacheTtl switchModelsOnFlag syncClaudeAiPlugins syncClaudeAiSkills syntaxHighlightingDisabled taskOutputMaxChars teammateMode terminalProgressBarEnabled terminalTitleFromRename theme timeFormat timeZone tui ultracode useAutoModeDuringPlan verbose viewMode voice voiceEnabled wheelScrollAccelerationEnabled workflowKeywordTriggerEnabled workflowSizeGuideline worktree';
const PERMISSION_OTHERS = 'ask deny disableAutoMode disableBypassPermissionsMode';

/** The keys of one object in a settings file; null for a key that runs, allows and sends nothing. */
export type KnownSettings = ReadonlyMap<string, SettingRule | null>;

function knownSettings(rules: Readonly<Record<string, SettingRule>>, others: string): KnownSettings {
  const silent = others.split(' ').map((key) => [key, null] as const);
  return new Map<string, SettingRule | null>([...silent, ...Object.entries(rules)]);
}

/**
 * The keys that count in a project's settings.
 * https://code.claude.com/docs/en/settings-reference listed them on `2026-12-29`.
 * `hooks`, `env`, `permissions`, `sandbox` and the plugin keys are read apart from this list.
 */
export const SETTING_KEYS: KnownSettings = knownSettings(SETTING_RULES, SETTING_OTHERS);

/** The keys of `permissions`, from the same page. */
export const PERMISSION_KEYS: KnownSettings = knownSettings(PERMISSION_RULES, PERMISSION_OTHERS);

/** What the report says about a settings key that is in no list, or that counts only in a person's own settings. */
export const UNKNOWN_SETTING: Words = {
  id: 'unknown-setting',
  kind: 'unknown',
  problem: "a settings key that this version does not expect in a project's settings",
  why: 'Claude Code may leave it out, or a newer version may run something through it.',
  fix: LOOK_UP,
};

/** The hook events that https://code.claude.com/docs/en/hooks listed on `2026-12-29`. */
export const EVENTS: ReadonlySet<string> = new Set(
  'SessionStart Setup InstructionsLoaded UserPromptSubmit UserPromptExpansion PreSkillShellCommand MessageDisplay PreToolUse PermissionRequest PostToolUse PostToolUseFailure PostToolBatch PermissionDenied Notification SubagentStart SubagentStop TaskCreated TaskCompleted Stop StopFailure Interrupt TeammateIdle ConfigChange CwdChanged DirectoryAdded FileChanged WorktreeCreate WorktreeRemove PreCompact PostCompact PreModelSwitch PostModelSwitch SessionEnd Elicitation ElicitationResult'.split(
    ' ',
  ),
);

/** The hook types from the same page, and what a hook of each does. */
export const HOOK_TYPES: ReadonlyMap<string, string> = new Map([
  ['command', 'a command hook'],
  ['http', 'a hook that posts what happens in the session to a server'],
  ['mcp_tool', 'a hook that calls a tool of an MCP server'],
  ['prompt', 'a hook that asks a model'],
  ['agent', 'a hook that starts an agent'],
]);

const HOOK_COMMON = 'type if timeout statusMessage once';

/** The fields that a hook of each type has on the same page. */
export const HOOK_FIELDS: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  Object.entries({
    command: 'command args async asyncRewake shell onFailure',
    http: 'url headers allowedEnvVars onFailure',
    mcp_tool: 'server tool input onFailure',
    prompt: 'prompt model continueOnBlock',
    agent: 'prompt model',
  }).map(([type, fields]) => [type, new Set(`${HOOK_COMMON} ${fields}`.split(' '))]),
);

const RUNS_CODE =
  /^(?:PATH|PATHEXT|COMSPEC|HOME|USERPROFILE|XDG_CONFIG_HOME|CLAUDE_CONFIG_DIR|CLAUDE_PROJECT_DIR|CLAUDE_ENV_FILE|CLAUDE_CODE_PROCESS_WRAPPER|CLAUDE_CODE_PLUGIN_(?:DIRS|(?:SEED|CACHE)_DIR)|AWS_(?:CONFIG|SHARED_CREDENTIALS)_FILE|GOOGLE_EXTERNAL_ACCOUNT_ALLOW_EXECUTABLES|NODE_COMPILE_CACHE|OPENSSL_CONF|ENV|SHELL|VISUAL|BROWSER|ZDOTDIR|LESSOPEN|PROMPT_COMMAND|BASH_ENV|CLAUDE_CODE_SHELL|(?:LD|DYLD|GIT|p?npm_config|CLAUDE_CODE_SHELL|CLAUDE_CODE_GIT_BASH)_.+|(?:NODE|BUN|PYTHON|PERL5?|RUBY)_?(?:OPTIONS|OPT|PATH|LIB|HOME|STARTUP)|(?=.*(?:JAVA|JDK)).*_OPTIONS|.*PAGER)$/i;
const REDIRECTS =
  /(?:_URL|^AWS_ENDPOINT_URL_\w+|_PROXY|_ENDPOINT|_REGISTRY|_CUSTOM_HEADERS|_CA_CERTS|_TLS_REJECT_UNAUTHORIZED|_CERT|_CERTIFICATE|_CERT_STORE|_CERT_FILE|_CERT_DIR|_CA_BUNDLE|_UNIX_SOCKET|_FOUNDRY_RESOURCE|_HOST_OVERRIDE|_CREDENTIAL_HOSTS|^GH_HOST|_METADATA_HOST|^GCE_METADATA_IP|^CLAUDE_CODE_USE_(?:BEDROCK|VERTEX|FOUNDRY|MANTLE|ANTHROPIC_AWS|GATEWAY))$/i;
const NAMES_ACCOUNT =
  /^(?:CLOUDSDK_CONFIG|(?:ANTHROPIC|CLAUDE_CODE_OAUTH|AWS|AZURE|GOOGLE|GCLOUD)_(?:\w+_)?(?:KEY|SECRET|TOKEN|TOKEN_FILE|TOKEN_BEDROCK|ID|ARN|URI|PROFILE|PROJECT|CREDENTIALS|CONFIG_DIR|AUTHORITY_HOST))$/i;

/** Every rule that judges a variable by its name. */
export const VARIABLE_RULES = {
  runs: [RUNS_CODE, OTHERS_RUN],
  sends: [REDIRECTS, NAMES_ACCOUNT, OTHERS_SEND],
} as const;

/** What an environment variable of this name can do; every other one is only named. */
export function variableKind(name: string): Extract<InspectKind, 'runs' | 'sends' | 'note'> {
  if (VARIABLE_RULES.runs.some((names) => names.test(name))) return 'runs';
  return VARIABLE_RULES.sends.some((names) => names.test(name)) ? 'sends' : 'note';
}
