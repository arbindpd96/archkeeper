import type { ComposeCatalog, ComposeTool } from '../compose-schema.js';
import type { ProjectConfig } from '../config-schema.js';
import { shown } from './fix-text.js';
import type { Found, Install } from './install.js';

const SKILL_FILE = /(?:^|\/)skills\/([^/]+)\/SKILL\.md$/;
const TOOLS = ['superpowers', 'specKit'] as const;

/** The first of the tools that has a skill of this name, or whose prefix the name starts with. */
export function toolWithSkill(name: string, tools: readonly ComposeTool[]): ComposeTool | undefined {
  return tools.find(
    ({ skills, skillPrefixes }) =>
      skills.includes(name) || skillPrefixes.some((prefix) => name.startsWith(prefix)),
  );
}

/**
 * INS-15 (ADR-0008): a skill of the kit with a name that a tool the config composes with uses too. No skill the kit
 * ships today has one, which test/compose.test.ts holds; one from another version of the kit may.
 */
export function overlapFindings(
  { lock, state, tree }: Pick<Install, 'lock' | 'state' | 'tree'>,
  chosen: ProjectConfig['compose'],
  catalog: ComposeCatalog,
): Found[] {
  const tools = TOOLS.filter((tool) => chosen[tool]).map((tool) => catalog[tool]);
  return [...new Set([...tree.keys(), ...lock.files.keys()])].flatMap((file): Found[] => {
    const skill = SKILL_FILE.exec(file)?.[1];
    const tool = skill === undefined ? undefined : toolWithSkill(skill, tools);
    if (tool === undefined || state(file) === undefined) return [];
    return [
      {
        id: 'INS-15',
        severity: 'warn',
        file,
        line: null,
        problem: `this skill of the kit has a name that ${tool.name} uses too.`,
        why: 'Claude may load the wrong one of two skills with the same name.',
        fix: `keep the one from ${tool.name} and delete ${shown(file)}, or stop using ${tool.name} here.`,
      },
    ];
  });
}
