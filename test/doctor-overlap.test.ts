import { describe, expect, it } from 'vitest';
import type { DoctorFinding } from '../src/core/doctor/finding.js';
import { CONFIG, installAt, installed, WHY } from './doctor-install-helpers.js';
import { edit, kitWith } from './update-helpers.js';

// No skill the kit ships has a name of either tool, so here each tool gets one that a kit skill has.
const CLASHING = kitWith({
  'modules/compose.json': (text) =>
    text.replace('"brainstorming"', '"why"').replace('"skills": []', '"skills": ["start"]'),
});

async function overlaps(compose: object, catalog?: typeof CLASHING): Promise<DoctorFinding[]> {
  const dir = await installed();
  edit(dir, CONFIG, (text) => JSON.stringify({ ...(JSON.parse(text) as object), compose }));
  const { findings } = installAt(dir, catalog === undefined ? {} : { catalog });
  return findings.filter(({ id }) => id === 'INS-15');
}

describe('INS-15: a kit skill with a name that a chosen tool uses too (ADR-0008)', () => {
  it.each([
    ['Superpowers', { superpowers: true }, WHY],
    ['Spec Kit', { specKit: true }, '.claude/skills/start/SKILL.md'],
  ])('names the skill and the tool, for %s', async (tool, compose, file) => {
    const found = await overlaps(compose, CLASHING);
    expect(found.map((one) => [one.file, one.severity])).toEqual([[file, 'warn']]);
    expect(found[0]?.problem).toContain(tool);
  });

  it('is silent for a tool the project does not use, and for the kit as it ships', async () => {
    expect(await overlaps({}, CLASHING)).toEqual([]);
    expect(await overlaps({ superpowers: true, specKit: true })).toEqual([]);
  });
});
