import type { Brand } from '../core/brand.js';
import { WORDS } from '../core/command-words.js';
import { configPath } from '../core/config.js';
import { quotedCommand, saidInFull } from '../core/shown.js';
import { escapeUnprintable } from '../core/text.js';
import { commandMeaning, isAgreed, recordAgreement } from '../hooks/runtime/stop/agreement.js';
import type { Cancelled } from './cancelled.js';
import { detectedStopCommand } from './init-stop-check.js';
import { npmRunsSaid, npmSettingsSaid } from './npm-settings.js';
import { hookRuns, type Planned, type Run } from './run.js';
import { STOP_CHECK, STOP_OPTION, stopCommand } from './stop-option.js';
import { agreesToStop } from './unasked-commands.js';

type AgreementRun = Pick<Run, 'rootReal' | 'brand' | 'asking'>;

/** The stop check's command as the project's files define it when the plan is shown, and whether the user agreed to it. */
export interface StopAgreement {
  readonly command: string;
  /** What a yes covers, as `commandMeaning` hashes it; undefined where there is nothing to agree to. */
  readonly id: string | undefined;
  readonly problem?: string;
  /** The package.json script npm runs, which the user sees before they agree. */
  readonly script?: string | undefined;
  /** What npm would run, as the row of a question says it. */
  readonly runs?: string | undefined;
  /** What each `.npmrc` sets for npm, as a clause such as `.npmrc sets registry`. */
  readonly settings?: readonly string[];
  readonly agreed: boolean;
  /** Whether this run sets the command, so that the user has just chosen it. */
  readonly chosenNow: boolean;
  /** Whether it is the command init detects, the only one `--stop-check` agrees to, as a clone's config may name any. */
  readonly detected: boolean;
}

const howToAgree = ({ detected }: StopAgreement): string =>
  `update in a terminal${detected ? `, or ${WORDS.setup} with --stop-check,` : ''}`;

/**
 * Reads the agreement before anything is asked, so a file that changes while a question waits is not agreed to
 * unseen. Undefined while no stop check runs a command.
 */
export function stopAgreement(run: AgreementRun, planned: Planned): StopAgreement | undefined {
  const command = stopCommand(planned.next.config) ?? [];
  if (!hookRuns(planned, STOP_CHECK, run.brand) || command.length === 0) return undefined;
  const onDisk = stopCommand(planned.existing?.config);
  const shown = {
    command: quotedCommand(command),
    chosenNow: JSON.stringify(onDisk) !== JSON.stringify(command),
    detected: JSON.stringify(detectedStopCommand(planned)) === JSON.stringify(command),
  };
  const meaning = commandMeaning(run.rootReal, command);
  if ('problem' in meaning) return { ...shown, id: undefined, problem: meaning.problem, agreed: false };
  const agreed = isAgreed(run.rootReal, meaning.id, run.brand);
  const settings = npmSettingsSaid(meaning.settings);
  const { id, script } = meaning;
  return { ...shown, id, script, runs: npmRunsSaid(run.rootReal, command, script), settings, agreed };
}

/** The agreement a run ends with, and whether the user gave it. */
export interface StopAnswer {
  readonly agreement: StopAgreement | undefined;
  readonly yes: boolean;
}

function withScript(agreement: StopAgreement): string {
  const facts = standsFor(agreement);
  return facts.length === 0 ? agreement.command : `${agreement.command} (${facts.join('; ')})`;
}

// What npm would run for the command, which its own words do not say.
function standsFor({ script, settings = [] }: StopAgreement): string[] {
  return [...(script === undefined ? [] : [`package.json: ${saidInFull(script)}`]), ...settings];
}

/** How a run can still get a yes to the stop check's command. */
interface Chance {
  /** Whether a yes can come at all: from a person, or from `--stop-check`. */
  readonly asks: boolean;
  /** Whether a question of its own shows the command to a person. */
  readonly interactive: boolean;
  /** The id of what a person has already seen and said yes to in this run. */
  readonly seen?: string | undefined;
  readonly brand: Brand;
}

/**
 * What a plan says of a stop check the user has not agreed to: what it would run, or that it waits for a yes.
 * A question that shows the command in full needs no second line about it.
 */
export function agreementWarnings(
  agreement: StopAgreement | undefined,
  { asks, interactive, seen, brand }: Chance,
): string[] {
  if (agreement === undefined || agreement.agreed) return [];
  const { chosenNow, problem, id } = agreement;
  if (problem !== undefined) return [waitsWarning(agreement, escapeUnprintable(problem))];
  if (chosenNow) {
    return interactive || standsFor(agreement).length === 0 || id === seen
      ? []
      : [`the stop check will run ${withScript(agreement)} before Claude stops, without asking`];
  }
  if (!asks) return [waitsWarning(agreement, 'nobody has agreed to it in this folder as it stands now')];
  if (interactive) return [];
  return [
    `with your yes, the stop check runs ${withScript(agreement)} before Claude stops, without asking; remove ${STOP_OPTION} from ${configPath(brand)} unless you trust whoever wrote it`,
  ];
}

function waitsWarning(agreement: StopAgreement, why: string): string {
  return `the stop check does not run ${withScript(agreement)} yet: ${why}; run ${howToAgree(agreement)} to agree`;
}

/**
 * Whether the user agrees to the command: by `--stop-check`, for the command init detects, or by a yes to a question
 * that showed it (`seen`). Where that is no longer what would run, this asks again. A yes to the plan is none.
 */
export async function agrees(
  run: AgreementRun,
  agreement: StopAgreement | undefined,
  given: { readonly byFlag: boolean; readonly seen: string | undefined },
): Promise<boolean | Cancelled> {
  if (agreement?.id === undefined) return false;
  if (agreement.agreed || (given.byFlag && agreement.detected)) return true;
  if (!run.asking.interactive) return false;
  return agreement.id === given.seen || agreesToStop(run, agreement);
}

/** Records a yes once the plan is applied; returns the Next step for a check that stays off. */
export function settleAgreement(
  run: AgreementRun,
  agreement: StopAgreement | undefined,
  yes: boolean,
): string | undefined {
  if (agreement === undefined) return undefined;
  if (agreement.agreed) return undefined;
  if (yes && agreement.id !== undefined) {
    const saved = recordAgreement(run.rootReal, agreement.id, run.brand);
    if (saved.written) return undefined;
    run.asking.report.warn(
      `could not record your yes to the stop check: ${escapeUnprintable(saved.problem)}`,
    );
  }
  const fix =
    agreement.problem === undefined
      ? `run ${howToAgree(agreement)} to agree`
      : `${escapeUnprintable(agreement.problem)}, so fix that and run update`;
  return `The stop check does not run ${agreement.command} (${STOP_OPTION} in ${configPath(run.brand)}) in this folder yet: ${fix}.`;
}
