import { readdirSync } from 'node:fs';
import path from 'node:path';
import { quoted } from '../core/text.js';
import { lstatOrUndefined } from './project-files.js';

const SKILLS = '.claude/skills';
const TARGETS = ['.specify', '.claude', SKILLS];
/** The folders Spec Kit writes in there. Some file systems fold more letters than A to Z, and so do these flags. */
const OWN_SKILL = /^speckit-/iu;

function linkBelow(root: string, folder: string): string | undefined {
  for (const entry of readdirSync(path.join(root, folder), { withFileTypes: true })) {
    const child = `${folder}/${entry.name}`;
    if (folder === SKILLS && !OWN_SKILL.test(entry.name)) continue;
    if (entry.isSymbolicLink()) return child;
    const below = entry.isDirectory() ? linkBelow(root, child) : undefined;
    if (below !== undefined) return below;
  }
  return undefined;
}

function firstLink(root: string): string | undefined {
  const linked = TARGETS.find((target) => lstatOrUndefined(path.join(root, target))?.isSymbolicLink());
  if (linked !== undefined) return linked;
  return lstatOrUndefined(path.join(root, SKILLS)) === undefined ? undefined : linkBelow(root, SKILLS);
}

/**
 * Why Spec Kit may not write in this project, or undefined when it may. It writes through a link, so one that a cloned
 * project brings, such as at `.claude/skills/speckit-plan/SKILL.md`, would replace a file anywhere on the machine.
 */
export function unsafeForSpecKit(rootReal: string): string | undefined {
  try {
    const link = firstLink(rootReal);
    return link === undefined
      ? undefined
      : `${quoted(link)} is a link, and Spec Kit would write to where it leads`;
  } catch {
    return `${SKILLS} could not be checked for links`;
  }
}
