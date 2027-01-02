import { WORDS } from '../core/command-words.js';
import { formerName, SLASH } from '../core/slash-names.js';
import { type StackProfile, stackSummary } from '../core/stack-profile.js';
import { RESTART_STEP } from './plan-lines.js';

function toolLine(profile: StackProfile): string[] {
  const { formatters, linters, typeCheckers, testRunners } = profile.tools;
  const jobs: [string, readonly string[]][] = [
    ['format', formatters],
    ['lint', linters],
    ['types', typeCheckers],
    ['tests', testRunners],
  ];
  const found = jobs
    .filter(([, tools]) => tools.length > 0)
    .map(([job, tools]) => `${job}: ${tools.join(', ')}`);
  return found.length === 0 ? [] : [`  ${found.join('; ')}`];
}

function extrasLine(profile: StackProfile): string[] {
  const { claudeMd, agentsMd, settings, hooks, skills } = profile.claude;
  const setup = [
    ...(claudeMd ? ['CLAUDE.md'] : []),
    ...(agentsMd ? ['AGENTS.md'] : []),
    ...(settings ? ['.claude/settings.json'] : []),
    ...(hooks ? ['.claude/hooks'] : []),
    ...(skills ? ['.claude/skills'] : []),
  ];
  const extras = [
    ...(profile.frameworks.length > 0 ? [`frameworks: ${profile.frameworks.join(', ')}`] : []),
    ...(profile.monorepo ? ['a monorepo root'] : []),
    ...(setup.length > 0 ? [`already has ${setup.join(', ')}`] : []),
  ];
  return extras.length === 0 ? [] : [`  ${extras.join('; ')}`];
}

/** The detected stack in a few lines, the first step of init. */
export function detectedLines(profile: StackProfile): string[] {
  const summary = stackSummary(profile);
  const found = summary === '' ? 'no TS/JS or Python project files' : summary;
  return [`Detected: ${found}`, ...toolLine(profile), ...extrasLine(profile)];
}

const START_NAMES = [SLASH.start, formerName(SLASH.start) ?? SLASH.start];

// One step, not two, since the demo tapes' frames have no row left under init's output.
const COMMIT_STEP = `Commit what ${WORDS.setup} wrote, so your team gets it too, then restart Claude Code.`;

/** What a person does whose project leaves the kit's hooks and skills out of git. */
export const IGNORED_STEP =
  'Git ignores .claude/. To share its hooks and skills, take it out of .gitignore, then commit.';

/**
 * What init says about the user's team: to `commit` what it wrote, that the project's .gitignore leaves `.claude/` out
 * (`ignored`), or nothing.
 */
export type TeamAdvice = 'commit' | 'ignored' | 'none';

/** The slash command that starts a feature, by the name this project has it under, or undefined without one. */
export function startCommand(files: readonly string[]): string | undefined {
  const name = START_NAMES.find((known) => files.includes(`.claude/skills/${known}/SKILL.md`));
  return name === undefined ? undefined : `/${name}`;
}

/** The steps to take once init has applied its plan, with any `more` last, such as the stop check's. */
export function nextSteps(files: readonly string[], more: readonly string[], team: TeamAdvice): string[] {
  const start = startCommand(files);
  return [
    team === 'commit' ? COMMIT_STEP : RESTART_STEP,
    ...(team === 'ignored' ? [IGNORED_STEP] : []),
    ...(start === undefined ? [] : [`In Claude Code, run ${start} <name> to start your first feature.`]),
    ...more,
  ];
}
