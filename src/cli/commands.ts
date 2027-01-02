/** How the README shows a command: the tape that renders its GIF and the README section that embeds it. */
interface CommandDemo {
  readonly tape: string;
  readonly section: string;
}

/**
 * One CLI command in the registry; one without a demo in the README yet is `internal: true`.
 * This file imports nothing, since `scripts/check-demos.mjs` reads it without a build.
 */
interface CommandInfo {
  readonly name: string;
  /** Names it had before, which work for good and which no help shows. */
  readonly was?: readonly string[];
  readonly summary: string;
  /** What the one-screen help says of it, where `<kit>` stands for our name; null, with the reason, leaves it out there. */
  readonly short: string | null;
  /** What to type behind its name there. */
  readonly takes?: string;
  readonly demo?: CommandDemo;
  readonly internal?: true;
}

/** Every command the CLI has; `main` registers exactly these, and check-demos holds each to the demo rule. */
export const COMMANDS: readonly CommandInfo[] = [
  {
    name: 'setup',
    was: ['init'],
    summary: 'Detect the stack, show the plan and set up Claude Code in this project',
    short: 'set up this project',
    demo: { tape: 'setup', section: 'Quick start' },
  },
  {
    name: 'update',
    summary: 'Bring in a newer version and config changes, never overwriting your edits',
    short: 'get a newer version, keep your changes',
    demo: { tape: 'lifecycle', section: 'Update and remove' },
  },
  {
    name: 'remove',
    was: ['uninstall'],
    summary: 'Remove what setup added and you left unchanged, keeping a backup',
    short: 'take <kit> out again',
    demo: { tape: 'lifecycle', section: 'Update and remove' },
  },
  {
    name: 'check',
    was: ['doctor'],
    summary: 'Check the install and the memory files Claude Code loads, changing nothing',
    short: 'find what is wrong or out of date',
    demo: { tape: 'check', section: 'Check' },
  },
  {
    name: 'fix',
    summary: 'Show each fix drafted in Claude Code, and write the ones you approve',
    short: 'go through the drafted fixes, one by one',
    internal: true,
  },
  {
    name: 'scan',
    was: ['inspect'],
    summary: 'List what a downloaded project would run, allow or send, before you open it',
    short: 'look into a downloaded project first',
    takes: '<folder>',
    demo: { tape: 'scan', section: 'Scan a downloaded project' },
  },
  {
    name: 'parts',
    was: ['modules'],
    summary: 'List the parts of the setup, or turn one on or off',
    short: 'turn parts on or off',
    demo: { tape: 'parts', section: 'Turn parts on or off' },
  },
  {
    name: 'design',
    was: ['tokens'],
    summary: "Check the project's design tokens, or import them from a design tool's export",
    // Only a project with design tokens needs it, and the short help is for everybody.
    short: null,
    demo: { tape: 'design', section: 'Design tokens' },
  },
];
