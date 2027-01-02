import { nodeSignals } from './detect-node.js';
import { pythonSignals } from './detect-python.js';
import { helpingFiles } from './command-table.js';
import { languageCommands } from './language-commands.js';
import { languageFormatters } from './language-files.js';
import { openView } from './open-view.js';
import type { Stack } from './schema-parts.js';
import {
  type ClaudeSetup,
  FRAMEWORKS,
  inOrder,
  LANGUAGES,
  type ProjectView,
  type StackProfile,
  type StackSignals,
  TOOL_JOBS,
  type ToolsByJob,
} from './stack-profile.js';

/** Root docs that instructions may point to, in this order, matched in any case. */
const DOC_NAMES = ['README.md', 'CONTRIBUTING.md', 'ARCHITECTURE.md'];

function claudeSetup(view: ProjectView, names: readonly string[]): ClaudeSetup {
  const claude = names.includes('.claude') ? view.list('.claude') : [];
  return {
    claudeMd: names.includes('CLAUDE.md') || claude.includes('CLAUDE.md'),
    agentsMd: names.includes('AGENTS.md'),
    settings: claude.includes('settings.json'),
    hooks: claude.includes('hooks'),
    skills: claude.includes('skills'),
  };
}

// The name as it is on disk, so a pointer opens on a case-sensitive file system too.
function docNames(names: readonly string[]): string[] {
  return DOC_NAMES.flatMap((doc) =>
    names.filter((name) => name.toLowerCase() === doc.toLowerCase()).slice(0, 1),
  );
}

function toolsByJob(tools: readonly string[], names: readonly string[]): ToolsByJob {
  return {
    formatters: [...inOrder(TOOL_JOBS.formatters, tools), ...languageFormatters(names)],
    linters: inOrder(TOOL_JOBS.linters, tools),
    typeCheckers: inOrder(TOOL_JOBS.typeCheckers, tools),
    testRunners: inOrder(TOOL_JOBS.testRunners, tools),
  };
}

/**
 * Detects a project's stack, tools, commands, docs and Claude Code setup, reading only through `view` (ADR-0006).
 * A file it cannot parse, such as malformed TOML, becomes a warning, and the rest still counts.
 */
export function detectStack(view: ProjectView): StackProfile {
  const names = view.list('');
  const node = nodeSignals(view, names);
  const python = pythonSignals(view, names);
  const found: StackSignals[] = [node, python].filter((signals) => signals !== undefined);
  const warnings = found.flatMap((signals) => signals.warnings);
  const open = openView(view, warnings);
  // Read here too, so that one which may not be read gives its warning.
  for (const file of helpingFiles(names)) open.read(file);
  // A Gemfile beside a package.json, say, may be there for one tool, so a second language must prove a test.
  const others = languageCommands(open).filter(
    ({ commands }) => commands.test !== undefined || found.length === 0,
  );
  const stack: Stack[] = [
    ...(node === undefined ? [] : ['ts' as const]),
    ...(python === undefined ? [] : ['python' as const]),
  ];
  return {
    stack,
    languages: inOrder(LANGUAGES, [
      ...found.flatMap((signals) => signals.languages),
      ...others.map(({ language }) => language),
    ]),
    packageManager: node?.packageManager ?? null,
    pythonManager: python?.pythonManager ?? null,
    tools: toolsByJob(
      found.flatMap((signals) => signals.tools),
      names,
    ),
    frameworks: inOrder(
      FRAMEWORKS,
      found.flatMap((signals) => signals.frameworks),
    ),
    monorepo: found.some((signals) => signals.monorepo),
    ...(node?.pnp === true ? { pnp: true } : {}),
    commands: found.flatMap((signals) => signals.commands),
    docs: docNames(names),
    claude: claudeSetup(view, names),
    warnings,
  };
}
