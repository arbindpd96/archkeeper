import { describe, expect, it } from 'vitest';
import { runInit, runModules } from './init-helpers.js';
import { projectText } from './install-helpers.js';
import { CASES, offWords, project, secondRun } from './modules-same.js';

describe('modules enable leaves the project as init with the same choice leaves it, the lock included', () => {
  it.each(CASES)('$id on $preset', async ({ preset, id }) => {
    const without = offWords(preset, id);
    const [dir, same] = [await project(preset, without), await project(preset, without)];
    const ran = await runModules(dir, ['enable', id, '--yes']);
    expect(ran.code, ran.stderr).toBe(0);
    const init = await runInit(same, [`--modules=+${id}`, '--yes']);
    expect(init.code, init.stderr).toBe(0);
    expect(projectText(dir)).toBe(projectText(same));
    await secondRun(dir, ['enable', id, '--yes']);
  });
});
