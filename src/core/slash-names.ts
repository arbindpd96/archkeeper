/**
 * The kit's short slash commands. Manifests and templates read a name as `{{slash.<key>}}`, hooks and the CLI from here.
 * To rename one, change its value, and list its old skill files under `retired` in the module that writes them.
 */
export const SLASH = { start: 'start', save: 'save', decide: 'decide', map: 'map', fix: 'fix' } as const;

/** The name of each slash command in one project. */
export type SlashNames = Readonly<Record<keyof typeof SLASH, string>>;

/** What each command was called before 0.4.0, by its old name. */
export const FORMER_SLASH: ReadonlyMap<string, string> = new Map([
  ['new-feature', SLASH.start],
  ['handoff', SLASH.save],
  ['adr', SLASH.decide],
  ['update-map', SLASH.map],
  ['doctor-fix', SLASH.fix],
]);

/** The old name of a short slash command, which it keeps in a project where the short one is the user's own. */
export function formerName(name: string): string | undefined {
  return [...FORMER_SLASH].find(([, now]) => now === name)?.[0];
}
