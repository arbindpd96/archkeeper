import { parse, TomlError } from 'smol-toml';
import { parseJson } from './json.js';
import { recordOf } from './stack-profile.js';

/** The manifest of an npm package. */
export const PACKAGE_JSON = 'package.json';

/** The manifest of a Python project. */
export const PYPROJECT = 'pyproject.toml';

/** The package.json fields that name other packages. */
export const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];

/** The object in a package.json text, or undefined when it holds none. */
export function packageManifest(text: string): Readonly<Record<string, unknown>> | undefined {
  const parsed = parseJson(text);
  return parsed.ok ? recordOf(parsed.value) : undefined;
}

/** The table in a TOML text, or undefined when the text is not valid TOML. */
export function tomlTable(text: string): Readonly<Record<string, unknown>> | undefined {
  try {
    return parse(text);
  } catch (error) {
    if (error instanceof TomlError) return undefined;
    throw error;
  }
}
