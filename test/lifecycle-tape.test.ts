import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { git } from './helpers.js';
import {
  MAX_TYPED_AND_SLEPT,
  type Played,
  playTape,
  PROMPT,
  type Ran,
  ranOf,
  rowsOf,
  SCREEN,
  typedAndSlept,
} from './tape-player.js';
import { edit, read } from './update-helpers.js';

const PERL_EDIT = /^perl -pi -e 's\/([^/]+)\/([^/]*)\/' (\S+)$/u;

/** The tape as played, with `git status --porcelain` and AGENTS.md once it has. */
interface Lifecycle extends Played {
  readonly status: string;
  readonly agents: string;
}

// perl -pi -e 's/from/to/' replaces the first match on each line of the file, in place.
function perlEdit(dir: string, [command, from = '', to = '', file = '']: RegExpExecArray): Ran {
  const pattern = new RegExp(from, 'u');
  edit(dir, file, (text) =>
    text
      .split('\n')
      .map((line) => line.replace(pattern, to))
      .join('\n'),
  );
  return ranOf(command);
}

async function play(): Promise<Lifecycle> {
  const tape = await playTape('lifecycle', [[PERL_EDIT, perlEdit]]);
  const status = git(tape.dir, 'status', '--porcelain', '--untracked-files=all');
  return { ...tape, status, agents: read(tape.dir, 'AGENTS.md') };
}

let playing: Promise<Lifecycle> | undefined;

// The tape plays once, in whichever test asks first; each check reads what that run printed and left behind.
function played(): Promise<Lifecycle> {
  playing ??= play();
  return playing;
}

function commandOf(runs: readonly Ran[], command: string): Ran {
  const found = runs.find((ran) => ran.command === `${BRAND.binName} ${command}`);
  if (found === undefined) throw new Error(`lifecycle.tape never runs ${command}`);
  return found;
}

describe('lifecycle.tape shows update and uninstall within its frame (#40, #41)', () => {
  it('holds each screen, from one clear to the next, to 22 rows: the lines typed, the output and the prompt', async () => {
    const { screens } = await played();
    expect(screens).toHaveLength(3);
    for (const screen of screens) {
      const shown = screen.map((row) => row.text).join('\n');
      expect(rowsOf(screen), shown).toBeLessThanOrEqual(SCREEN.rows);
    }
  });

  it("fits every line in 100 columns: each typed with the prompt, and each printed but a kit command's first", async () => {
    const { runs, typed } = await played();
    const printed = runs.flatMap((ran) => (ran.named ? ran.lines.slice(1) : ran.lines));
    const shown = [...typed.map((line) => `${PROMPT}${line}`), ...printed];
    expect(shown.filter((line) => line.length > SCREEN.columns)).toEqual([]);
  });

  it('waits each time for one line its command prints once done, within 100 columns, and for no typed text', async () => {
    const { screens, waits, typed } = await played();
    expect(waits).toHaveLength(3);
    for (const wait of waits) {
      const pattern = new RegExp(wait.pattern, 'u');
      // A wait reads the screen as it is, from the last clear on.
      const after = wait.after.flatMap((ran) => ran.lines);
      const texts = screens.map((rows) => rows.map((row) => row.text));
      const screen = texts.find((shown) => after.every((line) => shown.includes(line))) ?? [];
      const matching = screen.filter((line) => pattern.test(line));
      expect(matching, wait.pattern).toHaveLength(1);
      // After the run's Done line, so the Sleep that follows the wait shows all that the command printed.
      const done = after.findIndex((line) => line.startsWith('Done.'));
      expect(done, `${wait.pattern}: its command printed no Done line`).toBeGreaterThanOrEqual(0);
      expect(after.indexOf(matching[0] ?? ''), wait.pattern).toBeGreaterThan(done);
      expect(matching[0]?.length).toBeLessThanOrEqual(SCREEN.columns);
      expect(
        typed.filter((line) => pattern.test(line)),
        wait.pattern,
      ).toEqual([]);
    }
  });

  it('runs update, which merges its change into the edited block, writes no sidecar and exits 0', async () => {
    const update = commandOf((await played()).runs, 'update --yes');
    expect(update.code).toBe(0);
    expect(update.lines).toContain('  modify    AGENTS.md (merge agent-rules)');
    expect(update.lines.join('\n')).not.toContain(BRAND.sidecarSuffix);
  });

  it('runs uninstall, which leaves only AGENTS.md, its edited block kept, and README.md untracked', async () => {
    const { runs, status, agents } = await played();
    const [, from = '', to = ''] = runs.map((ran) => PERL_EDIT.exec(ran.command)).find(Boolean) ?? [];
    expect(commandOf(runs, 'uninstall --yes').code).toBe(2);
    expect(status).toBe('?? AGENTS.md\n?? README.md\n');
    expect(agents.match(/:begin [\w-]+/gu)).toEqual([':begin agent-rules']);
    expect([from, to]).not.toContain('');
    expect(agents).toContain(to);
    expect(agents).not.toContain(from);
  });

  it('types and sleeps for at most 18 s, so the GIF, with its three runs, stays within the 20 s cap', () => {
    expect(typedAndSlept('lifecycle')).toBeLessThanOrEqual(MAX_TYPED_AND_SLEPT);
  });
});
