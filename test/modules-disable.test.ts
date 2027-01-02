import { describe, expect, it } from 'vitest';
import { runInit, runModules } from './init-helpers.js';
import { CASES, offWords, ownFiles, project, secondRun } from './modules-same.js';
import { CONFIG, read, SETTINGS } from './update-helpers.js';

// Each hook entry stays where it was, so the settings may list the events in another order than a fresh init.
function comparable(files: Record<string, string>): Record<string, unknown> {
  const settings = files[SETTINGS];
  return settings === undefined ? files : { ...files, [SETTINGS]: JSON.parse(settings) as unknown };
}

// init removes nothing it installed earlier, so the config is compared with init run again, the files with a fresh one.
describe('modules disable leaves the config of init with the same choice, and the files of a fresh one', () => {
  const needed = ['base', 'turn'];

  it.each(CASES.filter(({ id }) => !needed.includes(id)))('$id on $preset', async ({ preset, id }) => {
    const words = offWords(preset, id);
    const [dir, again, chosen] = [await project(preset), await project(preset), await project(preset, words)];
    const ran = await runModules(dir, ['disable', id, '--yes']);
    expect(ran.code, ran.stderr).toBe(0);
    await runInit(again, [`--modules=${words}`, '--yes']);
    expect(read(dir, CONFIG)).toBe(read(again, CONFIG));

    const [left, fresh] = [ownFiles(dir), ownFiles(chosen)];
    expect(comparable(left)).toMatchObject(comparable(fresh));
    // Besides those, only the documents the user writes in.
    const others = Object.keys(left).filter((file) => !(file in fresh));
    expect(others.filter((file) => !file.startsWith('docs/'))).toEqual([]);
    await secondRun(dir, ['disable', id, '--yes']);
  });
});
