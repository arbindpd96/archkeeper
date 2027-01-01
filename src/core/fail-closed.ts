import type { ModuleManifest } from './manifest-schema.js';
import { moduleOptions, type ResolvedOptions } from './options.js';
import { whenMismatch } from './when.js';

/** The hook scripts to register so that Claude Code refuses a call when one of them cannot run (ADR-0023). */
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
