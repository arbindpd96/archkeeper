import type { ComposeTool } from '../core/compose-schema.js';
import type { InstallOutcome } from './compose-program.js';
import type { GitState } from './git-state.js';
import { gitProblem } from './init-answers.js';
import type { ExistingConfig, NextConfig } from './init-config.js';
import type { InitRun, Planned } from './init-run.js';
import type { SpecKit } from './spec-kit.js';

/** How the offer ended, and what git said before Spec Kit wrote anything, once a program was started. */
export type SpecKitOffer = Pick<Planned, 'specKit' | 'gitBefore'>;

function question({ name, commands }: ComposeTool): string {
  return (
    `Install ${name} now? This runs: ${commands.join(' && ')}. The first command downloads the specify program from ` +
    'PyPI, the Python package index, or from the index your uv is set to, and Python too if uv finds none. It ' +
    'replaces another version of specify that uv installed. The second writes .specify/ and ' +
    '.claude/skills/speckit-* here, whose skills and scripts Claude Code can then run'
  );
}

function forceQuestion({ name, commands }: ComposeTool): string {
  return (
    `${name} stopped, because this folder is not empty. Run it again with --force? This runs: ` +
    `${commands.at(-1) ?? ''} --force. It replaces files of the same name in .specify/ and ` +
    '.claude/skills/speckit-*, your own changes to them included, without asking'
  );
}

// Spec Kit may replace files, so the user hears before the question that git could not bring them back.
function warnOfGit(run: InitRun, { name }: ComposeTool): GitState {
  const state = run.session.context.gitState(run.rootReal);
  if (state !== 'clean') {
    run.asking.report.warn(`Commit first: ${name} may replace files, and ${run.root} ${gitProblem(state)}.`);
  }
  return state;
}

// Undefined when Spec Kit is set up, null when the user cancels, else the reason it is not. Only a terminal is asked
// about `--force`: no flag stands for that yes.
async function install(
  run: InitRun,
  tool: ComposeTool,
  specKit: SpecKit,
): Promise<string | undefined | null> {
  const problem = specKit.installCli(tool.knownGood.version);
  if (problem !== undefined) return problem;
  const first = specKit.setUp(false);
  if (first === undefined || !first.refused || !run.asking.interactive) return first?.reason;
  const answer = await run.asking.prompter.confirm(forceQuestion(tool), false);
  if (answer === undefined) return null;
  return answer ? specKit.setUp(true)?.reason : first.reason;
}

// The flag is a yes of its own, though only in a run that may write. Otherwise only a terminal asks, and only in the
// run that chose Spec Kit: a choice someone committed in the config never leads to the question. A yes gives what git
// says of the project as it is now.
async function consent(
  run: InitRun,
  tool: ComposeTool,
  offer: { readonly specKit: SpecKit; readonly chosenNow: boolean },
): Promise<GitState | 'no' | 'cancelled'> {
  const { asking, flags } = run;
  const flagged = flags.installSpecKit === true;
  const mayStart = asking.interactive ? flagged || offer.chosenNow : flagged && asking.yes;
  if (!mayStart) return 'no';
  if (!offer.specKit.hasUv()) {
    asking.report.warn(`${tool.name} needs uv, and there is no uv on PATH outside this project.`);
    return 'no';
  }
  const git = warnOfGit(run, tool);
  const answer = flagged || (await asking.prompter.confirm(question(tool), false));
  if (answer === undefined) return 'cancelled';
  return answer ? git : 'no';
}

function sayIfThere({ asking, flags }: InitRun, { name }: ComposeTool, chosenNow: boolean): void {
  if (!chosenNow && flags.installSpecKit !== true) return;
  asking.report.say(`${name} is already set up here: the project has a .specify.`);
}

async function installAndReport(
  run: InitRun,
  tool: ComposeTool,
  specKit: SpecKit,
): Promise<InstallOutcome | null> {
  const { asking } = run;
  asking.report.say(`Installing ${tool.name}; this may take a few minutes.`);
  const problem = await install(run, tool, specKit);
  if (problem === null) return null;
  if (problem === undefined) {
    asking.report.say(`${tool.name} is installed. Its files are yours: commit them with the rest.`);
    return 'installed';
  }
  asking.report.warn(
    `Installing ${tool.name} failed (${problem}). To add it, run: ${tool.commands.join(' && ')}`,
  );
  return 'failed';
}

/**
 * Offers to install Spec Kit before init plans its own files (ADR-0008, ADR-0018), so that what Spec Kit writes is
 * there first and counts as the user's. It does so only after a yes or `--install-spec-kit`. A failure is one warning
 * with the commands to run by hand, never an error. Null when the user cancels a question.
 */
export async function offerSpecKit(
  run: InitRun,
  existing: ExistingConfig | undefined,
  next: NextConfig,
): Promise<SpecKitOffer | null> {
  const { flags, session } = run;
  if (!next.config.compose.specKit || flags.dryRun === true) return {};
  const chosenNow = flags.with !== undefined || existing?.raw.compose === undefined;
  const tool = session.catalog.compose.specKit;
  const specKit = session.context.specKitFor(run.rootReal, session.context.home);
  if (specKit.isSetUp()) {
    sayIfThere(run, tool, chosenNow);
    return { specKit: 'already-installed' };
  }
  const gitBefore = await consent(run, tool, { specKit, chosenNow });
  if (gitBefore === 'cancelled') return null;
  if (gitBefore === 'no') return { specKit: 'printed' };
  const outcome = await installAndReport(run, tool, specKit);
  return outcome === null ? null : { specKit: outcome, gitBefore };
}
