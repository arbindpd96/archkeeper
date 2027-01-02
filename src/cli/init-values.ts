import path from 'node:path';
import { isRecorded } from '../core/lock.js';
import { mapValues } from '../core/map-seed.js';
import { projectValues } from '../core/project-values.js';
import type { Stack } from '../core/schema-parts.js';
import type { StackProfile } from '../core/stack-profile.js';
import type { TemplateScope } from '../core/template.js';
import { lstatOrUndefined } from './project-files.js';
import { mapView, projectView } from './project-view.js';
import type { Run } from './run.js';
import { type KitState, projectDesign } from './tokens-table.js';

const MAP_MODULE = 'architecture-map';

// Whether init may still write the map, a create-only file (ADR-0014).
// Only then are git's files worth listing, which can take 5 s and 32 MiB in a large repository.
function seedsMap(rootReal: string, { kits, lock }: KitState): boolean {
  const files = kits.find((kit) => kit.manifest.id === MAP_MODULE)?.manifest.files ?? [];
  const target = files.find((file) => file.strategy === 'create-only')?.to;
  if (target === undefined || isRecorded(lock, target)) return false;
  return lstatOrUndefined(path.join(rootReal, target)) === undefined;
}

/** The template values init renders with: AGENTS.md's commands and docs, the map's seed and the token table. */
export function initValues(
  run: Run,
  profile: StackProfile,
  stack: readonly Stack[],
  state: KitState,
): TemplateScope {
  const tracked = seedsMap(run.rootReal, state) ? run.session.context.trackedFiles(run.rootReal) : undefined;
  return {
    ...projectValues(profile, stack, projectView(run.rootReal)),
    ...mapValues(profile, mapView(run.rootReal), tracked, run.brand),
    ...projectDesign(run.rootReal, state, run.brand),
  };
}
