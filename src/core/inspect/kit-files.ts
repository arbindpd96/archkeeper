import type { Brand } from '../brand.js';
import { type KitModule, templatePath } from '../loader.js';
import { kitScope, renderTemplate } from '../template.js';
import { asLfText } from '../text.js';
import type { InspectView } from './view.js';

/** A file as this version of the kit writes it. */
export interface KitFile {
  readonly bytes: string;
  readonly size: number;
}

/** The kit's skills that let Claude use tools without asking, by their path in a project. */
export type KitSkills = ReadonlyMap<string, KitFile>;

/** The key of a skill's head that lets Claude use tools without asking. */
export const ALLOWED_TOOLS = 'allowed-tools';
const SKILL = /^\.claude\/skills\/[^/]+\/SKILL\.md$/;

/** What the kit writes for a source of its own. */
export function kitFileOf(source: string): KitFile {
  const bytes = asLfText(source);
  return { bytes, size: new TextEncoder().encode(bytes).length };
}

/** Whether a regular file behind no link holds the kit's bytes. One of another size is not opened. */
export function isOwnFile(view: InspectView, file: string, { bytes, size }: KitFile): boolean {
  const read = view.isPlainFile(file, size) ? view.read(file) : undefined;
  return read?.kind === 'text' && read.text === bytes;
}

/** Finds the {@link KitSkills} of the kit's own modules, and asks nothing of the inspected folder. */
export function kitSkillsOf(modules: Iterable<KitModule>, brand: Brand): KitSkills {
  const scope = kitScope(brand);
  const skills = new Map<string, KitFile>();
  for (const { manifest, file, sources } of modules) {
    for (const { from, to } of manifest.files) {
      const source = from === undefined ? undefined : sources.get(templatePath(manifest.id, from));
      if (source?.includes(`\n${ALLOWED_TOOLS}:`) !== true) continue;
      const path = renderTemplate(to, scope, file);
      if (SKILL.test(path)) skills.set(path, kitFileOf(renderTemplate(source, scope, path)));
    }
  }
  return skills;
}
