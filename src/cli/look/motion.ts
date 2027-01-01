import type { ReadStream } from 'node:tty';
import { type Building, BUILT, HIGHEST_LIFT, STONES, UNBUILT } from './banner.js';
import { page } from './lines.js';
import { untilKey } from './terminal.js';
import type { Theme } from './theme.js';

/** Where the arch is built: how it looks there, how high the window is, and the way out and in. */
export interface Stage {
  readonly theme: Theme;
  readonly rows: number;
  readonly write: (text: string) => void;
  readonly keyboard: ReadStream;
}

/** One moment of the work, for the picture of it. */
export interface Scene {
  readonly building: Building;
  readonly done: number;
  /** What is being written, such as a folder; unescaped, so a picture shows it only through the blocks. */
  readonly label: string;
}

/** Tells that `done` pieces of the work are finished and what comes next. */
export type Report = (done: number, label: string) => void;

const FALL_PER_HALF_ROW_MS = 90;
const CTRL_C = '\u0003';

/**
 * Runs the work and lays a stone of the arch with every ninth of it. The keystone falls into its place at the end, for
 * 360 ms or until a key. Where nothing may move, only the finished picture is printed.
 *
 * The cursor stays visible and every frame ends below the picture, so an error or a signal leaves nothing to repair.
 */
export async function building<Result>(
  stage: Stage,
  total: number,
  picture: (scene: Scene) => readonly string[],
  work: (report: Report) => Result | Promise<Result>,
): Promise<Result> {
  const show = screenFor(stage, picture);
  show({ building: UNBUILT, done: 0, label: '' });
  const result = await work((done, label) => {
    const laid = Math.floor((STONES * done) / Math.max(1, total));
    show({ building: { laid, lift: HIGHEST_LIFT }, done, label });
  });
  // Only a terminal hands its keys over one by one; a pipe as keyboard could not end the fall.
  const falls = stage.theme.moves && stage.keyboard.isTTY;
  const pressed = falls ? await dropKeystone(stage.keyboard, total, show) : undefined;
  show({ building: BUILT, done: total, label: '' });
  // The raw keyboard of the fall hands Ctrl+C over as a key, so the signal it stands for is sent here.
  if (pressed?.includes(CTRL_C) === true) process.kill(process.pid, 'SIGINT');
  return result;
}

async function dropKeystone(
  keyboard: ReadStream,
  total: number,
  show: (scene: Scene) => void,
): Promise<string | undefined> {
  for (let lift = HIGHEST_LIFT; lift > 0; lift -= 1) {
    show({ building: { laid: STONES, lift }, done: total, label: '' });
    const pressed = await untilKey(keyboard, FALL_PER_HALF_ROW_MS);
    if (pressed !== undefined) return pressed;
  }
  return undefined;
}

// Each picture is drawn over the last one. One that the window cannot hold would scroll, so there only the last is shown.
function screenFor(
  { theme, rows, write }: Stage,
  picture: (scene: Scene) => readonly string[],
): (scene: Scene) => void {
  let drawn = 0;
  return (scene) => {
    const lines = picture(scene);
    const moves = theme.moves && lines.length < rows;
    if (!moves && scene.building !== BUILT) return;
    const back = drawn === 0 ? '' : `\u001b[${String(drawn)}A\u001b[J`;
    write(back + page(lines));
    drawn = lines.length;
  };
}
