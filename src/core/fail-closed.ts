import type { ModuleManifest } from './manifest-schema.js';
import { moduleOptions, type ResolvedOptions } from './options.js';
import { whenMismatch } from './when.js';

/**
 * The hook scripts to register with `onFailure: "block"`, which asks Claude Code to refuse a call when one cannot run:
 * those that the selected modules' `failClosed` names while its options hold (ADR-0023).
 */
export function failClosedScripts(
  manifests: readonly ModuleManifest[],
  options: ResolvedOptions | undefined,
): ReadonlySet<string> {
  const scripts = manifests.flatMap((manifest) => {
    const { failClosed } = manifest;
    if (failClosed === undefined) return [];
    const off = whenMismatch(failClosed.when, [], moduleOptions(options, manifest), []);
    return off === undefined ? failClosed.hooks : [];
  });
  return new Set(scripts);
}
