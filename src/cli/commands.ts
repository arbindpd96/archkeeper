/** How the README shows a command: the tape that renders its GIF and the README section that embeds it. */
export interface CommandDemo {
  readonly tape: string;
  readonly section: string;
}

/**
 * One CLI command in the registry (#26): a user-facing command declares its demo, and one without a README
 * section yet is `internal: true`. `scripts/check-demos.mjs` reads this file with Node's type stripping, so it
 * imports nothing.
 */
export interface CommandInfo {
  readonly name: string;
  readonly summary: string;
  readonly demo?: CommandDemo;
  readonly internal?: true;
}

/** Every command the CLI has; `main` registers exactly these, and check-demos holds each to the demo rule. */
export const COMMANDS: readonly CommandInfo[] = [
  {
    name: 'init',
    summary: 'Detect the stack, show the plan and set up Claude Code in this project',
    demo: { tape: 'init', section: 'Quick start' },
  },
  {
    name: 'update',
    summary: 'Take kit fixes and config changes, never overwriting your edits',
    demo: { tape: 'lifecycle', section: 'Update and uninstall' },
  },
  {
    name: 'uninstall',
    summary: 'Remove what the kit added and you left unchanged, keeping a backup',
    demo: { tape: 'lifecycle', section: 'Update and uninstall' },
  },
  {
    name: 'doctor',
    summary: 'Check the install and the memory files Claude Code loads, changing nothing',
    demo: { tape: 'doctor', section: 'Doctor' },
  },
  {
    name: 'fix',
    summary: 'Show each fix the doctor-fix skill drafted, and write the ones you approve',
    internal: true,
  },
  {
    name: 'inspect',
    summary: 'List what a downloaded project would run, allow or send, before you open it',
    demo: { tape: 'inspect', section: 'Inspect a downloaded project' },
  },
  {
    name: 'modules',
    summary: 'List the parts of the setup, or turn one on or off',
    demo: { tape: 'modules', section: 'Turn parts on or off' },
  },
  {
    name: 'tokens',
    summary: "Check the project's design tokens, or import them from a design tool's export",
    demo: { tape: 'design-tokens', section: 'Design tokens' },
  },
];
