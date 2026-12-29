import { configPath } from '../core/config.js';
import { escapeUnprintable, isStringList, quoted } from '../core/text.js';
import { commandMeaning, isAgreed, recordAgreement } from '../hooks/runtime/stop/agreement.js';
import { hookRuns, type InitRun, type Planned } from './init-run.js';

const MODULE = 'stop-check';
const OPTION = 'checks.stop';

type AgreementRun = Pick<InitRun, 'rootReal' | 'brand' | 'asking'>;

/** The stop check's command as the project's files define it when the plan is shown, and whether the user agreed to it. */
export interface StopAgreement {
  readonly command: string;
  /** What a yes covers, as `commandMeaning` hashes it; undefined where there is nothing to agree to. */
  readonly id: string | undefined;
  readonly problem?: string;
  /** The package.json script npm runs, which the user sees before they agree. */
  readonly script?: string | undefined;
  readonly agreed: boolean;
  /** Whether this run sets the command, so that the user has just chosen it. */
  readonly chosenNow: boolean;
}

/**
 * Reads the agreement before anything is asked, so a file that changes while a question waits is not agreed to
 * unseen. Undefined while no stop check runs a command.
 */
export function stopAgreement(run: AgreementRun, planned: Planned): StopAgreement | undefined {
  const command = planned.next.config.options[MODULE]?.[OPTION];
  if (!hookRuns(planned, MODULE, run.brand) || !isStringList(command) || command.length === 0) {
    return undefined;
  }
  const onDisk = planned.existing?.config.options[MODULE]?.[OPTION];
  const shown = {
    command: quoted(command.join(' ')),
    chosenNow: JSON.stringify(onDisk) !== JSON.stringify(command),
  };
  const meaning = commandMeaning(run.rootReal, command);
  if ('problem' in meaning) return { ...shown, id: undefined, problem: meaning.problem, agreed: false };
  const agreed = isAgreed(run.rootReal, meaning.id, run.brand);
  return { ...shown, id: meaning.id, script: meaning.script, agreed };
}

/** The agreement a run ends with, and whether the user gave it. */
export interface StopAnswer {
  readonly agreement: StopAgreement | undefined;
  readonly yes: boolean;
}

function withScript(agreement: StopAgreement): string {
  const { command, script } = agreement;
  return script === undefined ? command : `${command} (package.json: ${quoted(script)})`;
}

/** Shows what a command from the config runs now while the user has not agreed to it as it stands. */
export function agreementWarnings(agreement: StopAgreement | undefined): string[] {
  if (agreement === undefined || agreement.agreed || agreement.chosenNow) return [];
  const why =
    agreement.problem === undefined
      ? 'nobody has agreed to it in this folder as it stands now'
      : escapeUnprintable(agreement.problem);
  return [
    `the stop check does not run ${withScript(agreement)} yet: ${why}; agree by running update in a terminal, or init with --stop-check`,
  ];
}

/**
 * Whether the user agrees to the command. A yes to the plan counts, since the plan and its questions named the
 * command, and so does `--stop-check`; a terminal run with nothing to write asks; any other run gives no agreement.
 */
export async function agrees(
  { asking }: AgreementRun,
  agreement: StopAgreement | undefined,
  given: { readonly byFlag: boolean; readonly byPlan: boolean },
): Promise<boolean> {
  if (agreement?.id === undefined) return false;
  if (agreement.agreed || given.byFlag) return true;
  if (!asking.interactive) return false;
  if (given.byPlan) return true;
  const question = `Let the stop check run ${withScript(agreement)} before Claude stops, without asking?`;
  return (await asking.prompter.confirm(question, false)) === true;
}

/**
 * Records a yes once the plan is applied, and returns the Next step for a check that stays off without one; a yes
 * that cannot be written leaves the check off too.
 */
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
      ? 'run update in a terminal, or init with --stop-check, to agree'
      : `${escapeUnprintable(agreement.problem)}, so fix that and run update`;
  return `The stop check does not run ${agreement.command} (${OPTION} in ${configPath(run.brand)}) in this folder yet: ${fix}.`;
}
