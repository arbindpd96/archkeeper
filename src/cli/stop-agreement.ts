import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import { escapeUnprintable, isStringList, quoted } from '../core/text.js';
import { commandMeaning, isAgreed, recordAgreement } from '../hooks/runtime/stop/agreement.js';
import { hookRuns, type InitRun, type Planned } from './init-run.js';
import { detectedStopCommand } from './init-stop-check.js';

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
  /** Whether it is the command init detects, the only one `--stop-check` agrees to, as a clone's config may name any. */
  readonly detected: boolean;
}

const howToAgree = ({ detected }: StopAgreement): string =>
  `update in a terminal${detected ? ', or init with --stop-check,' : ''}`;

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
    detected: JSON.stringify(detectedStopCommand(planned)) === JSON.stringify(command),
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

/**
 * Shows under the plan what the command runs now while the user has not agreed to it as it stands: npm's script for a
 * command this run sets, since the question about it named only the command, and else that the check waits for a yes,
 * or, where this run `asks` for one, what that yes lets run.
 */
export function agreementWarnings(
  agreement: StopAgreement | undefined,
  { asks, brand }: { readonly asks: boolean; readonly brand: Brand },
): string[] {
  if (agreement === undefined || agreement.agreed) return [];
  if (asks && !agreement.chosenNow && agreement.problem === undefined) {
    return [
      `with your yes, the stop check runs ${withScript(agreement)} before Claude stops, without asking; remove ${OPTION} from ${configPath(brand)} unless you trust whoever wrote it`,
    ];
  }
  if (agreement.chosenNow && agreement.problem === undefined) {
    return agreement.script === undefined
      ? []
      : [`the stop check will run ${withScript(agreement)} before Claude stops, without asking`];
  }
  const why =
    agreement.problem === undefined
      ? 'nobody has agreed to it in this folder as it stands now'
      : escapeUnprintable(agreement.problem);
  return [
    `the stop check does not run ${withScript(agreement)} yet: ${why}; run ${howToAgree(agreement)} to agree`,
  ];
}

/**
 * Whether the user agrees to the command. A yes to the plan counts, since the plan and its questions named the
 * command, and so does `--stop-check` for the command init detects; a terminal run with nothing to write asks; any
 * other run gives no agreement.
 */
export async function agrees(
  { asking }: AgreementRun,
  agreement: StopAgreement | undefined,
  given: { readonly byFlag: boolean; readonly byPlan: boolean },
): Promise<boolean> {
  if (agreement?.id === undefined) return false;
  if (agreement.agreed || (given.byFlag && agreement.detected)) return true;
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
      ? `run ${howToAgree(agreement)} to agree`
      : `${escapeUnprintable(agreement.problem)}, so fix that and run update`;
  return `The stop check does not run ${agreement.command} (${OPTION} in ${configPath(run.brand)}) in this folder yet: ${fix}.`;
}
