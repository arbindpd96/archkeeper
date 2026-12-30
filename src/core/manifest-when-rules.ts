import type { Finding } from './errors.js';
import { jsonPath } from './issues.js';
import type { ModuleManifest } from './manifest-schema.js';
import { choiceProblem } from './options.js';

/** A cross-field rule of a manifest: what it breaks, or undefined when it holds. */
export type Rule = (manifest: ModuleManifest) => Finding | undefined;

/** A finding at a path inside the manifest. */
export function finding(path: readonly PropertyKey[], problem: string, hint: string): Finding {
  return { location: jsonPath(path), problem, hint };
}

function whenOptionFinding(
  manifest: ModuleManifest,
  when: ModuleManifest['when'],
  path: readonly PropertyKey[],
): Finding | undefined {
  for (const [name, value] of Object.entries(when?.options ?? {})) {
    const spec = Object.hasOwn(manifest.options, name) ? manifest.options[name] : undefined;
    const location = [...path, 'options', name];
    if (spec === undefined) {
      const known = Object.keys(manifest.options).join(', ') || 'none yet';
      return finding(
        location,
        'is not an option of this module',
        `declare it in options (declared: ${known})`,
      );
    }
    if (spec.type !== 'boolean' && spec.type !== 'string') {
      return finding(
        location,
        `is a ${spec.type} option`,
        'compare a boolean or string option: a when can compare only those',
      );
    }
    if (spec.type !== typeof value) {
      return finding(
        location,
        `is compared with a ${typeof value}`,
        `compare it with a ${spec.type}, its option type`,
      );
    }
  }
  return choiceFinding(manifest, when, path);
}

function choiceFinding(
  { options }: ModuleManifest,
  when: ModuleManifest['when'],
  path: readonly PropertyKey[],
): Finding | undefined {
  for (const [name, value] of Object.entries(when?.options ?? {})) {
    const spec = options[name];
    const refused = spec === undefined ? undefined : choiceProblem(spec, value);
    if (refused !== undefined) return finding([...path, 'options', name], refused.problem, refused.hint);
  }
  return undefined;
}

const failClosedFinding: Rule = (manifest) => {
  const when = manifest.failClosed?.when;
  if (when !== undefined && Object.keys(when.options).length === 0) {
    return finding(
      ['failClosed', 'when', 'options'],
      'names no option, so the guards would fail closed in every project',
      'name the option, and its value, that a project turns this on with',
    );
  }
  return whenOptionFinding(manifest, when, ['failClosed', 'when']);
};

/** Every `when` compares declared options with values they can have, and `failClosed` names at least one. */
export const whenOptions: Rule = (manifest) => {
  const own = whenOptionFinding(manifest, manifest.when, ['when']);
  if (own !== undefined) return own;
  const closed = failClosedFinding(manifest);
  if (closed !== undefined) return closed;
  for (const field of ['files', 'blocks'] as const) {
    for (const [index, entry] of manifest[field].entries()) {
      const result = whenOptionFinding(manifest, entry.when, [field, index, 'when']);
      if (result !== undefined) return result;
    }
  }
  return undefined;
};
