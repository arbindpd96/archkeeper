/** What pays for live sessions: a Claude plan, through its token, or an API key. */
export interface Credential {
  readonly variable: 'CLAUDE_CODE_OAUTH_TOKEN' | 'ANTHROPIC_API_KEY';
  readonly value: string;
  readonly paidBy: 'plan' | 'key';
  /** What a warning calls it, since the value may never be shown. */
  readonly called: string;
}

const PLAN = {
  variable: 'CLAUDE_CODE_OAUTH_TOKEN',
  paidBy: 'plan',
  called: "the plan's token in use",
} as const;
const KEY = { variable: 'ANTHROPIC_API_KEY', paidBy: 'key', called: 'the API key in use' } as const;

/**
 * Takes the plan's token or the API key from the environment of a manually started workflow run (ADR-0018).
 * Throws anywhere else, and when both are set, since Claude Code would then use the key and say nothing.
 */
export function liveCredential(env: NodeJS.ProcessEnv): Credential {
  if (env.GITHUB_ACTIONS !== 'true' || env.GITHUB_EVENT_NAME !== 'workflow_dispatch') {
    throw new Error(
      'A live run costs money and starts only from the Benchmark workflow, by hand (ADR-0018).',
    );
  }
  const found = [PLAN, KEY].flatMap((kind) => {
    const value = env[kind.variable] ?? '';
    return value === '' ? [] : [{ ...kind, value }];
  });
  const [credential, other] = found;
  if (other !== undefined) {
    throw new Error(
      `${PLAN.variable} and ${KEY.variable} are both set, and the key would pay without a word. Set only one.`,
    );
  }
  if (credential === undefined) {
    throw new Error(
      `${PLAN.variable} and ${KEY.variable} are empty. Add the one that pays as a secret of the workflow's environment.`,
    );
  }
  return credential;
}
