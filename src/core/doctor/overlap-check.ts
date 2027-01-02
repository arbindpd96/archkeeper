import { BRAND } from '../brand.js';
import type { ComposeCatalog, ComposeTool } from '../compose-schema.js';
import type { ProjectConfig } from '../config-schema.js';
import { projectSkillName } from '../skill-delivery.js';
import { renamedSkill, type SlashClash } from '../slash-skills.js';
import { shown } from './fix-text.js';
import type { Found, Install } from './install.js';
import { UPDATE } from './kit-fix.js';

const SKILL_FILE = /(?:^|\/)skills\/([^/]+)\/SKILL\.md$/;
const TOOLS = ['superpowers', 'specKit'] as const;

/** What these checks read of the plan update would make. */
interface Planned {
  readonly next: { readonly config: Pick<ProjectConfig, 'compose'> };
  readonly slashClashes: readonly SlashClash[];
}

/** The first of the tools that has a skill of this name, or whose prefix the name starts with. */
export function toolWithSkill(name: string, tools: readonly ComposeTool[]): ComposeTool | undefined {
  return tools.find(
    ({ skills, skillPrefixes }) =>
      skills.includes(name) || skillPrefixes.some((prefix) => name.startsWith(prefix)),
  );
}

// No skill the kit ships today has such a name, which test/compose.test.ts holds; one from another version may.
function toolFindings(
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

function clashFinding({ name, file, kitFile, hasBoth, instead }: SlashClash): Found {
  const common = { id: 'INS-15', file, line: null } as const;
  if (instead !== undefined) {
    return {
      ...common,
      severity: 'info',
      problem: `this is your own /${name}, so ${BRAND.displayName}'s is called /${instead} here.`,
      why: 'Claude Code runs only one of two commands with the same name.',
      fix: `nothing is required; to have the kit's as /${name}, rename yours and run ${UPDATE}.`,
    };
  }
  if (hasBoth) {
    return {
      ...common,
      severity: 'warn',
      problem: `this is your own /${name}, and the kit has a /${name} too.`,
      why: 'Claude Code runs only one of two commands with the same name.',
      fix: `rename yours, or delete ${shown(kitFile)} to do without the kit's.`,
    };
  }
  return {
    ...common,
    severity: 'info',
    problem: `this is your own /${name}, so ${BRAND.displayName} leaves out its /${name}.`,
    why: "the kit's texts still name that command, and mean the kit's.",
    fix: `nothing is required if that is on purpose; else rename yours and run ${UPDATE}.`,
  };
}

// An old skill the user changed stays at the update, so Claude Code lists it beside the one with the new name.
function formerFindings({ lock, state }: Pick<Install, 'lock' | 'state'>): Found[] {
  return [...lock.files.keys()].flatMap((file): Found[] => {
    const [old, next] = [projectSkillName(file), renamedSkill(file)];
    const now = next === undefined ? undefined : projectSkillName(next);
    if (old === undefined || next === undefined || now === undefined) return [];
    if (!lock.files.has(next) || state(file) === undefined || state(next) === undefined) return [];
    return [
      {
        id: 'INS-15',
        severity: 'info',
        file,
        line: null,
        problem: `/${old} is now /${now}, and both are here, since you changed this one.`,
        why: 'yours keeps working, but gets no later change of the kit.',
        fix: `nothing is required; to have one, move your changes to ${shown(next)} and delete this file.`,
      },
    ];
  });
}

/**
 * INS-15: two commands or skills for one name or one job.
 * A kit skill may share its name with the user's own, or with a tool the config composes with (ADR-0008).
 * An old kit skill the user changed may stand beside its successor.
 */
export function overlapFindings(
  install: Pick<Install, 'lock' | 'state' | 'tree'>,
  { next, slashClashes }: Planned,
  catalog: ComposeCatalog,
): Found[] {
  return [
    ...toolFindings(install, next.config.compose, catalog),
    ...slashClashes.map(clashFinding),
    ...formerFindings(install),
  ];
}
