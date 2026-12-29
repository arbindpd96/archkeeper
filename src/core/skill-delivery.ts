import { BRAND, type Brand } from './brand.js';
import type { SkillSource } from './config-schema.js';
import type { ModuleManifest } from './manifest-schema.js';
import { catalogOwnable } from './ownable.js';
import type { Ownable, PlanOp } from './plan-types.js';
import type { RenderTree } from './render-tree.js';
import type { TemplateScope } from './template.js';

const SKILL_COPY = /^\.(?:claude|agents)\/skills\/([^/]+)\/SKILL\.md$/;
const PROJECT_SKILL = /^\.claude\/skills\/([^/]+)\/SKILL\.md$/;
// The account that holds the marketplace repository; test/skill-delivery.test.ts holds it equal to package.json's.
const REPOSITORY_OWNER = 'arbindpd96';

/** Whether a project path is a skill, in Claude Code's folder or in the one Codex and Gemini CLI read. */
export function isSkillCopy(path: string): boolean {
  return SKILL_COPY.test(path);
}

/** The name of the skill at a path in `.claude/skills/`, or undefined for any other path. */
export function projectSkillName(path: string): string | undefined {
  return PROJECT_SKILL.exec(path)?.[1];
}

/** The tree without the skills where the plugin brings them (ADR-0016): every other file stays in the project. */
export function deliveredTree(tree: RenderTree, source: SkillSource): RenderTree {
  if (source === 'local') return tree;
  return new Map([...tree].filter(([path]) => !isSkillCopy(path)));
}

/** The skill copies a plan may take out while the plugin brings the skills: those a module of the catalog writes. */
export function skillsOwnable(
  manifests: readonly ModuleManifest[],
  source: SkillSource,
  brand: Brand = BRAND,
): Ownable {
  if (source === 'local') return () => false;
  const ownable = catalogOwnable(manifests, brand);
  return (path, entry) => entry === undefined && isSkillCopy(path) && ownable(path);
}

/** The template value for the command of a kit skill, `/{{skills.prefix}}<skill>`: the plugin puts its name first. */
export function skillValues(source: SkillSource, brand: Brand = BRAND): TemplateScope {
  return { skills: { prefix: source === 'plugin' ? `${brand.pluginName}:` : '' } };
}

/** The plugin that carries the skills, as Claude Code's records and commands name it. */
export function skillsPluginId(brand: Brand = BRAND): string {
  return `${brand.pluginName}@${brand.marketplaceName}`;
}

/** The two commands that add the marketplace and install the plugin for this project, which the user runs. */
export function pluginCommands(brand: Brand = BRAND): readonly [add: string, install: string] {
  return [
    `claude plugin marketplace add ${REPOSITORY_OWNER}/${brand.npmName}`,
    `claude plugin install ${skillsPluginId(brand)} --scope project`,
  ];
}

/** The skill copies a plan takes out of the project since the plugin brings the skills. */
export function removedCopies(ops: readonly PlanOp[], source: SkillSource): string[] {
  if (source === 'local') return [];
  return ops.filter(({ kind, path }) => kind === 'delete' && isSkillCopy(path)).map(({ path }) => path);
}
