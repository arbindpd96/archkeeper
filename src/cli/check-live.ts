import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { DoctorFinding } from '../core/doctor/finding.js';
import { npxLine } from '../core/command-words.js';
import {
  AGAIN,
  calledFindings,
  type LiveSetup,
  type LiveStart,
  NOTHING,
  unseen,
  untriedFindings,
} from '../core/doctor/live-hooks.js';
import type { CliContext } from './context.js';
import { type NoVersion, type Programs, WITHOUT } from './doctor-programs.js';
import { folded } from './output.js';

type Start = Exclude<ReturnType<Programs['starter']>, { without: unknown }>;

const sayFirst = (folder: string, name: string): string =>
  `Starting Claude Code once in a made-up project, ${folder}, to see whether it calls the hooks of ${name}, small programs that it starts by itself. No conversation starts, so it costs nothing. Your own hooks for SessionStart, SessionEnd and Setup run there too; an ordinary start leaves the Setup ones out. Of this project only the setting disableAllHooks goes there, if it is set, and the folder is deleted afterwards.`;

const FIX_START: Record<NoVersion['without'], string> = {
  none: `in a shell where claude starts, ${AGAIN}`,
  untrusted: `put the folder where Claude Code is installed on PATH, then ${AGAIN}`,
  unasked: NOTHING,
  silent: `run claude update, then ${AGAIN}`,
};

function startIn(room: string, { files }: LiveSetup, { output, brand }: CliContext, start: Start): LiveStart {
  const folder = path.join(room, 'project');
  for (const [file, text] of files) {
    const target = path.join(folder, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  output.stderr(`${folded(sayFirst(folder, brand.displayName), output.columns)}\n\n`);
  const log = path.join(room, 'debug.txt');
  const status = start(folder, log);
  return {
    status,
    log: existsSync(log) ? readFileSync(log, 'utf8') : '',
    marked: existsSync(path.join(folder, brand.stateDir)),
  };
}

function seen(setup: LiveSetup, context: CliContext, programs: Programs): DoctorFinding[] {
  if (setup.called.length === 0) {
    const problem = 'nothing was started: no unchanged hook of this project runs at the start of a session.';
    return [unseen(problem, NOTHING)];
  }
  const start = programs.starter();
  if (typeof start !== 'function') {
    return [unseen(`claude ${WITHOUT[start.without]}.`, FIX_START[start.without])];
  }
  const room = realpathSync.native(mkdtempSync(path.join(tmpdir(), `${context.brand.npmName}-live-`)));
  try {
    return calledFindings(setup, startIn(room, setup, context, start));
  } finally {
    rmSync(room, { recursive: true, force: true, maxRetries: 3 });
  }
}

/** Starts the installed Claude Code once in a made-up project and says which of the kit's hooks it called. */
export function liveFindings(
  setup: LiveSetup | undefined,
  context: CliContext,
  programs: Programs,
): DoctorFinding[] {
  if (setup === undefined) {
    const problem = 'nothing was started, since the setup could not be read.';
    return [unseen(problem, `mend what ${npxLine('check')} says about the setup, then ${AGAIN}`)];
  }
  return [...seen(setup, context, programs), ...untriedFindings(setup)];
}
