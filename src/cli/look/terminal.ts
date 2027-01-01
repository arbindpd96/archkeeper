import { once } from 'node:events';
import type { ReadStream, WriteStream } from 'node:tty';

/** What is known about the place a command prints to, before anything decides how to look there. */
export interface Terminal {
  /** False for a pipe and a file. */
  readonly isScreen: boolean;
  /** Bits of colour, as Node.js counts them: 1, 4, 8 or 24. */
  readonly depth: number;
  /** 0 when the terminal does not say. */
  readonly columns: number;
  readonly rows: number;
  readonly env: NodeJS.ProcessEnv;
  readonly platform: NodeJS.Platform;
}

/** Reads the facts about an output stream, such as `process.stdout`. */
export function terminalOf(
  stream: Partial<WriteStream>,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): Terminal {
  return {
    isScreen: stream.isTTY === true,
    depth: stream.getColorDepth?.(env) ?? 1,
    columns: stream.columns ?? 0,
    rows: stream.rows ?? 0,
    env,
    platform,
  };
}

/** Whether the environment says it is CI, as most CI services set `CI`; `false` and `0` say it is not. */
export function inCi(env: NodeJS.ProcessEnv): boolean {
  const ci = env.CI?.trim().toLowerCase();
  return ci !== undefined && ci !== '' && ci !== 'false' && ci !== '0';
}

/**
 * Whether a question can be asked. One whose keyboard is no terminal never resolves (reference §7.1), and a dumb
 * terminal cannot move its cursor, so no answers can be drawn there.
 */
export function canAsk({ isScreen, env }: Terminal, keyboard: Partial<ReadStream>): boolean {
  return isScreen && keyboard.isTTY === true && env.TERM !== 'dumb' && !inCi(env);
}

/** Waits for a key or until the time is over, and gives the keyboard back either way. */
export async function untilKey(keyboard: ReadStream, milliseconds: number): Promise<string | undefined> {
  const wait = new AbortController();
  const timer = setTimeout(() => {
    wait.abort();
  }, milliseconds);
  try {
    keyboard.setRawMode(true);
    const [typed] = (await once(keyboard, 'data', { signal: wait.signal })) as [Buffer | string];
    return typed.toString();
  } catch {
    // The time is over, or the keyboard is gone: both only end the wait.
    return undefined;
  } finally {
    clearTimeout(timer);
    keyboard.setRawMode(false);
    keyboard.pause();
  }
}
