import { configPath } from '../core/config.js';
import { STOP_CHECK_OFF } from '../core/doctor/check-traits.js';
import type { Found } from '../core/doctor/install.js';
import { UPDATE } from '../core/doctor/kit-fix.js';
import { escapeUnprintable } from '../core/text.js';
import { stopAgreement } from './stop-agreement.js';
import type { UpdatePlanned, UpdateRun } from './update-run.js';

/** INS-17: the config has the stop check run a command, and the user has not agreed to it here, so it runs nothing. */
export function stopCheckFindings(run: UpdateRun, planned: UpdatePlanned): Found[] {
  const agreement = stopAgreement(run, planned);
  if (agreement === undefined || agreement.agreed) return [];
  const { command, problem } = agreement;
  const why =
    problem === undefined
      ? 'nobody has agreed to it in this folder as it stands now; a changed script needs a new yes'
      : escapeUnprintable(problem);
  const first = problem === undefined ? '' : 'fix that, then ';
  return [
    {
      id: STOP_CHECK_OFF,
      severity: 'info',
      file: configPath(run.brand),
      line: null,
      problem: `the stop check does not run ${command} here: ${why}.`,
      why: 'Claude may stop while the tests fail, and each person agrees on their own computer.',
      fix: `${first}run ${UPDATE} in a terminal to agree.`,
    },
  ];
}
