import { BRAND, type Brand } from './brand.js';

const PROJECT_SKILL = /^\.claude\/skills\/([^/]+)\/SKILL\.md$/;
// The account that holds the marketplace repository; test/skill-delivery.test.ts holds it equal to package.json's.
const REPOSITORY_OWNER = 'arbindpd96';

/** The name of the skill at a path in `.claude/skills/`, or undefined for any other path. */
export function projectSkillName(path: string): string | undefined {
  return PROJECT_SKILL.exec(path)?.[1];
}

/** The kit's plugin, as Claude Code's records and commands name it. */
export function skillsPluginId(brand: Brand = BRAND): string {
  return `${brand.pluginName}@${brand.marketplaceName}`;
}

/** The GitHub repository whose marketplace holds the plugin, as `<owner>/<name>`. */
export function pluginRepository(brand: Brand = BRAND): string {
  return `${REPOSITORY_OWNER}/${brand.npmName}`;
}

/**
 * The two commands with which the user adds the marketplace and installs the plugin for this project.
 * The scope `local` keeps it out of the settings the team shares.
 */
export function pluginCommands(brand: Brand = BRAND): readonly [add: string, install: string] {
  return [
    `claude plugin marketplace add ${pluginRepository(brand)}`,
    `claude plugin install ${skillsPluginId(brand)} --scope local`,
  ];
}

/**
 * The two commands with which the user brings an installed plugin to the newest version.
 * They name the scope, since Claude Code before 2.1.281 looks only at `user` without it.
 */
export function pluginUpdateCommands(
  scope: string,
  brand: Brand = BRAND,
): readonly [fetch: string, update: string] {
  return [
    `claude plugin marketplace update ${brand.marketplaceName}`,
    `claude plugin update ${skillsPluginId(brand)} --scope ${scope}`,
  ];
}

/** The command that takes the plugin out of the scope it is installed in, which the user runs. */
export function pluginUninstallCommand(scope: string, brand: Brand = BRAND): string {
  return `claude plugin uninstall ${skillsPluginId(brand)} --scope ${scope}`;
}
