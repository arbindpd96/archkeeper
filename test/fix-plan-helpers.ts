import { realpathSync } from 'node:fs';
import { doctorView } from '../src/cli/doctor-view.js';
import { BRAND } from '../src/core/brand.js';
import { targetFinder } from '../src/core/doctor/import-target.js';
import { draftProblem } from '../src/core/fix/draft-checks.js';
import type { Draft } from '../src/core/fix/draft-format.js';
import type { FixProject } from '../src/core/fix/editable.js';
import { realTemp } from './helpers.js';

export const KIT_FILE = '.claude/rules/kit.md';
export const DRAFT: Draft = { file: 'CLAUDE.md', finding: 'MEM-12', old: 'old', new: 'new' };

/** The character of a code point, so that no test file holds one nobody can see. */
export const char = (code: number): string => String.fromCodePoint(code);

/** A project in which everything is loaded but what is in `unloaded/`, and the kit owns one rule. */
export function projectAt(dir: string): FixProject {
  const view = doctorView(realpathSync.native(dir), realTemp());
  return {
    view,
    find: targetFinder(view),
    loads: (file) => !file.startsWith('unloaded/'),
    kitOwns: (file) => file === KIT_FILE,
    brand: BRAND,
  };
}

/** Why a change of CLAUDE.md is refused, in a project with these other files. */
export function refusal(
  text: string,
  old: string,
  added: string,
  files: Record<string, string> = {},
): string {
  const project = projectAt(realTemp({ 'CLAUDE.md': text, ...files }));
  return draftProblem(project, { ...DRAFT, old, new: added }, text) ?? 'accepted';
}
