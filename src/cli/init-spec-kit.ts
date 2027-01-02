import type { ComposeTool } from '../core/compose-schema.js';
import type { InstallOutcome } from './compose-program.js';
import type { GitState } from './git-state.js';
import { GIT_WORDS } from './git-words.js';
import { CANCELLED, type Cancelled } from './cancelled.js';
import type { ExistingConfig, NextConfig } from './project-config.js';
import type { InitRun } from './init-run.js';
import type { Planned } from './run.js';
import type { Said } from './screen.js';
import type { SetUpProblem, SpecKit } from './spec-kit.js';

/** How the offer ended, and what git said before Spec Kit wrote anything, once a program was started. */
type SpecKitOffer = Pick<Planned, 'specKit' | 'gitBefore'>;

/** The user cancelled init at a question before the plan; `cancelled-late` once `specify` was installed. */
export type SpecKitCancelled = Cancelled | 'cancelled-late';

/** Why the two commands failed, which of them are left to run, and whether the second one ran. */
interface Failed {
  readonly reason: string;
  readonly left: readonly string[];
  readonly ran: boolean;
}

/** How the two commands went. */
type Attempt = 'set-up' | 'declined' | 'cancelled-late' | Failed;

const REMOVE_SPECIFY = 'uv tool uninstall specify-cli';
const SPECIFY_STAYS: Said = {
  text: `The specify program stays installed. To remove it, run: ${REMOVE_SPECIFY}`,
  run: [REMOVE_SPECIFY],
};
const LEFT_FILES =
  ' It may have left files in .specify/ and .claude/skills/speckit-*: look at them before you try again.';

/** What the offer leaves on the machine when the user cancels init; undefined when it started nothing. */
export function leftBySpecKit(outcome: Planned['specKit'] | SpecKitCancelled): Said | undefined {
  if (outcome === 'installed' || outcome === 'failed') return { text: 'What Spec Kit wrote stays.' };
  return outcome === 'declined' || outcome === 'cancelled-late' ? SPECIFY_STAYS : undefined;
}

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
    run.asking.report.warn(
      `Commit first: ${name} may replace files, and ${run.root} ${GIT_WORDS[state].problem}.`,
    );
  }
  return state;
}

async function installSpecKit(run: InitRun, tool: ComposeTool, specKit: SpecKit): Promise<Attempt> {
  const { commands, knownGood } = tool;
  const noProgram = specKit.installCli(knownGood.version);
  if (noProgram !== undefined) return { reason: noProgram, left: commands, ran: false };
  const ended = (problem: SetUpProblem | undefined): Attempt =>
    problem === undefined ? 'set-up' : { reason: problem.reason, left: commands.slice(-1), ran: problem.ran };
  const first = specKit.setUp(false);
  if (first?.refused !== true) return ended(first);
  const answer = await run.asking.prompter.confirm(forceQuestion(tool), false);
  if (answer === undefined) return 'cancelled-late';
  return answer ? ended(specKit.setUp(true)) : 'declined';
}

// No flag stands for the yes, and a choice someone committed in the config never leads to the question.
// A yes gives what git says of the project as it is now.
async function consent(
  run: InitRun,
  tool: ComposeTool,
  offer: { readonly specKit: SpecKit; readonly chosenNow: boolean },
): Promise<GitState | 'no' | Cancelled> {
  const { asking } = run;
  if (!asking.interactive || !offer.chosenNow) return 'no';
  const unsafe = offer.specKit.unsafe();
  if (unsafe !== undefined) {
    asking.report.warn(`${tool.name} was not started: ${unsafe}. Look at it before you run the commands.`);
    return 'no';
  }
  if (!offer.specKit.hasUv()) {
    asking.report.warn(`${tool.name} needs uv, and there is no uv on PATH outside this project.`);
    return 'no';
  }
  const git = warnOfGit(run, tool);
  const answer = await asking.prompter.confirm(question(tool), false);
  if (answer === undefined) return CANCELLED;
  return answer ? git : 'no';
}

async function installAndReport(
  run: InitRun,
  tool: ComposeTool,
  specKit: SpecKit,
): Promise<InstallOutcome | 'cancelled-late'> {
  const { say, warn } = run.asking.report;
  const { name, commands } = tool;
  say(`Installing ${name}; this may take a few minutes.`);
  const attempt = await installSpecKit(run, tool, specKit);
  if (attempt === 'cancelled-late') return attempt;
  if (attempt === 'set-up') {
    say(`${name} is installed. Its files are yours: commit them with the rest.`);
    return 'installed';
  }
  if (attempt === 'declined') {
    say(`${name} is not set up here. To do it later, run: ${commands.at(-1) ?? ''}`);
    say(SPECIFY_STAYS.text);
    return 'declined';
  }
  const files = attempt.ran ? LEFT_FILES : '';
  warn(`Installing ${name} failed (${attempt.reason}).${files} To add it, run: ${attempt.left.join(' && ')}`);
  return 'failed';
}

/**
 * Offers to install Spec Kit, only after a yes on a terminal (ADR-0008, ADR-0018); a failure is a warning.
 * Call it before init plans its own files, so that what Spec Kit writes counts as the user's.
 */
export async function offerSpecKit(
  run: InitRun,
  existing: ExistingConfig | undefined,
  next: NextConfig,
): Promise<SpecKitOffer | SpecKitCancelled> {
  const { flags, session } = run;
  if (!next.config.compose.specKit || flags.dryRun === true) return {};
  const chosenNow = flags.with !== undefined || existing?.raw.compose === undefined;
  const tool = session.catalog.compose.specKit;
  const specKit = session.context.specKitFor(run.rootReal, session.context.home);
  if (specKit.isSetUp()) {
    if (chosenNow) {
      run.asking.report.say(`This project already has a .specify, so nothing was started for ${tool.name}.`);
    }
    return { specKit: 'already-installed' };
  }
  const gitBefore = await consent(run, tool, { specKit, chosenNow });
  if (gitBefore === CANCELLED) return CANCELLED;
  if (gitBefore === 'no') return { specKit: 'printed' };
  const outcome = await installAndReport(run, tool, specKit);
  return outcome === 'cancelled-late' ? outcome : { specKit: outcome, gitBefore };
}
