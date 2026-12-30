import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { REPO_ROOT, tempDir, writeFiles } from './helpers.js';
import { playTape, ranOf, rowLimit, rowsOf } from './tape-player.js';

const TAPES = 'docs/media/tapes';
const TAPE = /^(.+)\.tape$/u;
// agents runs no init; test/compose-install.test.ts covers compose; hardcoded waits for the design-system module.
const NOT_PLAYED = new Set(['agents', 'compose', 'hardcoded']);
const live = readdirSync(path.join(REPO_ROOT, TAPES)).flatMap((file) => {
  const name = TAPE.exec(file)?.[1];
  const text = readFileSync(path.join(REPO_ROOT, TAPES, file), 'utf8');
  return name !== undefined && !NOT_PLAYED.has(name) && /^# live$/mu.test(text) ? [name] : [];
});
// All but clear and the kit's own commands goes to Claude Code or prints nothing; fix asks about drafts not stored here.
const SILENT = new RegExp(`^(?!clear$|${BRAND.binName} (?!fix$)).*$`, 'u');

describe('live tapes, recorded in the maintainer’s own home folder', () => {
  it.each(live)('%s holds init’s screen, with the warning about a sandbox that is on', async (tape) => {
    const home = tempDir();
    writeFiles(home, { '.claude/settings.json': '{ "sandbox": { "enabled": true } }\n' });
    const { screens } = await playTape(tape, [[SILENT, (_dir, [command]) => ranOf(command)]], { home });
    const [screen = []] = screens;
    const shown = screen.map((row) => row.text).join('\n');
    expect(shown).toContain('Next steps:');
    // One more row, since the copy's path under macOS's temp folder wraps init's first line.
    expect(rowsOf(screen) + 1, shown).toBeLessThanOrEqual(rowLimit(tape));
  });
});
